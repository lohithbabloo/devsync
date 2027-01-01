export const LOGOUT_KEY = "devsync:logout";
export const BFF = process.env.REACT_APP_AUTH_MODE === "bff";
if (process.env.REACT_APP_AUTH_MODE && !["legacy", "bff"].includes(process.env.REACT_APP_AUTH_MODE)) {
  throw new Error("Invalid authentication mode");
}
const ATTEMPT_KEY = "devsync.loginAttemptAt";
const LOOP_WINDOW_MS = 60000;
export const LOGIN_RETURN_PARAM = "__devsync_login_return";
let returnedFromLogin = false;
const ROUTE = /^\/[A-Za-z0-9_.-]+\/commits(?:\/[a-f0-9]{7,64})?\/?$/i;
const configuredAuthify = new URL(process.env.REACT_APP_AUTHIFY_URL || "http://localhost:8080");
if (!["http:", "https:"].includes(configuredAuthify.protocol) || configuredAuthify.username
    || configuredAuthify.password || configuredAuthify.pathname !== "/" || configuredAuthify.search || configuredAuthify.hash) {
  throw new Error("REACT_APP_AUTHIFY_URL must be an HTTP(S) origin");
}
export const AUTHIFY_ORIGIN = configuredAuthify.origin;

export function safeReturnTo(candidate, origin = window.location.origin) {
  const fallback = `${origin}/`;
  if (!candidate || candidate.length > 4096 || candidate.includes("\\")
      || Array.from(candidate).some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)
      || /%0[0-9a-f]|%1[0-9a-f]|%7f/i.test(candidate)) return fallback;
  try {
    const url = new URL(candidate, origin);
    if (url.origin !== origin || url.username || url.password) return fallback;
    if (url.pathname !== "/" && (!ROUTE.test(url.pathname) || /^\/\.{1,2}\//.test(url.pathname))) return fallback;
    return `${origin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

export function clearLoginAttempt() {
  returnedFromLogin = false;
  try { window.localStorage.removeItem(LOGOUT_KEY); } catch { /* Storage unavailable */ }
  window.__devsyncLoginStarted = false;
  try { window.sessionStorage.removeItem(ATTEMPT_KEY); } catch { /* Storage may be unavailable. */ }
}

export function consumeLoginReturn() {
  const current = new URL(window.location.href);
  if (!current.searchParams.getAll(LOGIN_RETURN_PARAM).includes("1")) return;
  returnedFromLogin = true;
  // Remove only our reserved marker, preserving the original query encoding/order.
  const kept = current.search.slice(1).split("&").filter((entry) => {
    try { return decodeURIComponent(entry.split("=", 1)[0]) !== LOGIN_RETURN_PARAM; }
    catch { return true; }
  });
  const clean = current.pathname + (kept.length ? `?${kept.join("&")}` : "") + current.hash;
  window.history.replaceState(window.history.state, "", clean);
}

// Runs before BrowserRouter mounts, so its initial location is the original route.
consumeLoginReturn();

export function beginLogin({ force = false, returnTo = window.location.href,
  navigate = (url) => window.location.replace(url) } = {}) {
  if (BFF) {
    if (!force) return false;
    const destination = new URL(safeReturnTo(returnTo));
    if (destination.searchParams.has("loginFailed")) destination.searchParams.delete("loginFailed");
    const login = new URL("/oauth2/authorization/authify", window.location.origin);
    login.searchParams.set("returnTo", destination.pathname + destination.search + destination.hash);
    navigate(login.toString());
    return true;
  }
  try {
    if (!force && window.localStorage.getItem(LOGOUT_KEY)) return false;
  } catch { /* Storage unavailable */ }
  // A page-local guard also works when browser storage is disabled.
  if (!force && (window.__devsyncLoginStarted || returnedFromLogin)) return false;
  try {
    const previous = Number(window.sessionStorage.getItem(ATTEMPT_KEY));
    if (!force && previous && Date.now() - previous < LOOP_WINDOW_MS) return false;
    window.sessionStorage.setItem(ATTEMPT_KEY, String(Date.now()));
  } catch { /* The page-local guard still prevents duplicate redirects. */ }
  window.__devsyncLoginStarted = true;
  const login = new URL("/oauth2/authorization/github", AUTHIFY_ORIGIN);
  const destination = safeReturnTo(returnTo);
  const fragmentAt = destination.indexOf("#");
  const beforeFragment = fragmentAt === -1 ? destination : destination.slice(0, fragmentAt);
  const fragment = fragmentAt === -1 ? "" : destination.slice(fragmentAt);
  // Public, one-use loop marker; never a credential or OAuth state replacement.
  login.searchParams.set("returnTo", `${beforeFragment}${beforeFragment.includes("?") ? "&" : "?"}${LOGIN_RETURN_PARAM}=1${fragment}`);
  navigate(login.toString());
  return true;
}
