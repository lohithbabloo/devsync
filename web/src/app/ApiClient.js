import axios from "axios";
import { installRequestLogging } from "./requestLogging";
import { AUTHIFY_ORIGIN, beginLogin, LOGOUT_KEY, BFF } from "./authNavigation";
import { bffLogout } from "./bffLogout";
import { installSessionRecovery } from "./authRecovery";

const baseUrl = axios.create({
  baseURL: BFF ? window.location.origin : `${AUTHIFY_ORIGIN}/`,
  withCredentials: true,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Control requests deliberately have no recovery interceptor.
const sessionClient = axios.create({ baseURL: `${AUTHIFY_ORIGIN}/`, withCredentials: true, timeout: 15000 });
installRequestLogging(sessionClient, "authify-session");
let csrfToken;
let csrfInFlight;

export function bootstrapSession() {
  if (BFF) return Promise.resolve();
  if (!csrfInFlight) {
    csrfInFlight = sessionClient.get("/auth/v1/csrf").then((response) => {
      csrfToken = response.data.token;
      return csrfToken;
    }).finally(() => { csrfInFlight = null; });
  }
  return csrfInFlight;
}

baseUrl.interceptors.request.use(async (config) => {
  if (BFF) {
    if (new URL(config.url, config.baseURL).origin !== window.location.origin ||
        !["/api/v1/user/me", "/api/v1/user", "/api/v1/csrf"].includes(config.url)) {
      throw new Error("Unsupported DevSync profile route");
    }
    if (config.method === "post") {
      const { data } = await baseUrl.get("/api/v1/csrf", { signal: config.signal });
      if (!data?.token) throw new Error("Missing CSRF token");
      config.headers.set("X-CSRF-TOKEN", data.token);
    }
    return config;
  }
  if (new URL(config.url, config.baseURL).origin !== AUTHIFY_ORIGIN) {
    throw new Error("Authify requests must use the configured origin");
  }
  config.headers = axios.AxiosHeaders.from(config.headers);

  // CSRF token
  const xsrfToken = document.cookie
    .split("; ")
    .find((row) => row.startsWith("XSRF-TOKEN="))
    ?.split("=")[1];

  if (!csrfToken && !xsrfToken && !["get", "head", "options"].includes((config.method || "get").toLowerCase())) {
    await bootstrapSession();
  }
  const token = csrfToken || (xsrfToken && decodeURIComponent(xsrfToken));
  if (token) {
    config.headers.set("X-XSRF-TOKEN", token);
  }

  return config;
});

installRequestLogging(baseUrl, BFF ? "devsync" : "authify");
if (BFF) baseUrl.interceptors.response.use(undefined, error => {
  if (error.response?.status === 401) window.dispatchEvent(new Event("devsync:authentication-required"));
  return Promise.reject(error);
});
const stopRecovery = BFF ? () => {} : installSessionRecovery(baseUrl, {
  refresh: async () => {
    const token = await bootstrapSession();
    await sessionClient.post("/auth/v1/refreshToken", null, { headers: { "X-XSRF-TOKEN": token } });
  },
  onAuthenticationRequired: (error, config) => {
    if (error.response?.data?.code === "SESSION_REVOKED" ||
        error.response?.headers?.["x-auth-error"] === "SESSION_REVOKED") {
      finishLogout();
      return;
    }
    window.dispatchEvent(new Event("devsync:authentication-required"));
    if (config.redirectOnAuthFailure !== false) beginLogin();
  },
});

function finishLogout() {
  stopRecovery();
  csrfToken = undefined;
  window.dispatchEvent(new Event("devsync:signed-out"));
  if (window.location.pathname !== "/") window.location.replace("/");
}

// Storage notifications carry no credentials and only reach other same-origin tabs.
window.addEventListener("storage", event => {
  if (event.key === LOGOUT_KEY && event.newValue) finishLogout();
});

export function logout(allDevices = false) {
  if (BFF) return bffLogout({ sso: allDevices });
  return allDevices
    ? endSession(baseUrl, "/api/v1/user/logout-all")
    : endSession(sessionClient, "/auth/v1/logout");
}

export function disconnectGithub() {
  return endSession(baseUrl, "/api/v1/github/disconnect");
}

async function endSession(client, path) {
  const token = await bootstrapSession();
  const headers = { "X-XSRF-TOKEN": token };
  const response = await client.post(path, null, { headers });
  if (response.status !== 204) throw new Error("Logout was not confirmed");
  try { window.localStorage.setItem(LOGOUT_KEY, String(Date.now())); } catch { /* Storage unavailable */ }
  finishLogout();
}

export default baseUrl;
