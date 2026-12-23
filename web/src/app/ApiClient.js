import axios from "axios";
import { installRequestLogging } from "./requestLogging";
import { AUTHIFY_ORIGIN, beginLogin } from "./authNavigation";
import { installSessionRecovery } from "./authRecovery";

const baseUrl = axios.create({
  baseURL: `${AUTHIFY_ORIGIN}/`,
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
  if (!csrfInFlight) {
    csrfInFlight = sessionClient.get("/auth/v1/csrf").then((response) => {
      csrfToken = response.data.token;
      return csrfToken;
    }).finally(() => { csrfInFlight = null; });
  }
  return csrfInFlight;
}

baseUrl.interceptors.request.use(async (config) => {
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

installRequestLogging(baseUrl, "authify");
installSessionRecovery(baseUrl, {
  refresh: async () => {
    const token = await bootstrapSession();
    await sessionClient.post("/auth/v1/refreshToken", null, { headers: { "X-XSRF-TOKEN": token } });
  },
  onAuthenticationRequired: (error, config) => {
    window.dispatchEvent(new Event("devsync:authentication-required"));
    if (config.redirectOnAuthFailure !== false) beginLogin();
  },
});

export default baseUrl;
