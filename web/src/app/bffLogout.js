import { AUTHIFY_ORIGIN, LOGOUT_KEY } from "./authNavigation";

// Used by the same-origin client at cutover. Never send this request through legacy JWT recovery.
export async function bffLogout({ sso = false } = {}) {
  const options = { credentials: "same-origin", redirect: "error", cache: "no-store",
    signal: window.AbortSignal?.timeout?.(15000) };
  const csrf = await fetch("/api/v1/csrf", options);
  if (!csrf.ok) throw new Error("Session check failed");
  const { token } = await csrf.json();
  if (!token) throw new Error("Missing CSRF token");
  const result = await fetch(sso ? "/api/v1/logout/sso" : "/api/v1/logout", {
    ...options, method: "POST", headers: { "X-CSRF-TOKEN": token },
  });
  if (result.status !== (sso ? 200 : 204)) throw new Error("Logout was not confirmed");
  const confirmation = sso ? await result.json() : null;
  if (sso) {
    const destination = new URL(confirmation.confirmationUrl);
    if (destination.origin !== AUTHIFY_ORIGIN || destination.pathname !== "/connect/logout"
        || destination.username || destination.password) throw new Error("Invalid logout destination");
  }
  try { window.localStorage.setItem(LOGOUT_KEY, String(Date.now())); } catch { /* Storage unavailable */ }
  window.dispatchEvent(new Event("devsync:signed-out"));
  if (sso) window.location.assign(confirmation.confirmationUrl);
}
