import axios from "axios";

const RECOVERABLE = new Set(["ACCESS_TOKEN_EXPIRED", "ACCESS_TOKEN_MISSING"]);
const TERMINAL = new Set(["SESSION_EXPIRED", "SESSION_REVOKED", "ACCESS_TOKEN_INVALID", "ACCOUNT_UNAVAILABLE", "AUTHENTICATION_REQUIRED",
  "REFRESH_TOKEN_MISSING", "REFRESH_TOKEN_INVALID", "REFRESH_TOKEN_EXPIRED"]);

export function isCredentialFailure(error) {
  const code = errorCode(error);
  return error.response?.status === 401 && (RECOVERABLE.has(code) || TERMINAL.has(code));
}

function errorCode(error) {
  return error.response?.data?.code || axios.AxiosHeaders.from(error.response?.headers).get("X-Auth-Error");
}

export function installSessionRecovery(client, { refresh, onAuthenticationRequired }) {
  let inFlight = null;
  let generation = 0;
  let ended = false;
  client.interceptors.request.use((config) => {
    config._authGeneration = generation;
    return config;
  });

  function isProtectedRequest(config) {
    try {
      const base = new URL(client.defaults.baseURL);
      const target = new URL(config.url, config.baseURL || base);
      return target.origin === base.origin && target.pathname.startsWith("/api/");
    } catch { return false; }
  }

  function endSession(error, config) {
    if (!ended) {
      ended = true;
      onAuthenticationRequired(error, config);
    }
  }

  client.interceptors.response.use((response) => response, async (error) => {
    const config = error.config;
    if (!config || config.skipAuthRecovery || !isProtectedRequest(config) || !isCredentialFailure(error)) {
      return Promise.reject(error);
    }
    if (ended) return Promise.reject(error);
    if (config.signal?.aborted || config.cancelToken?.reason) return Promise.reject(new axios.CanceledError());
    const code = errorCode(error);
    if (!RECOVERABLE.has(code) || config._authRetried) {
      endSession(error, config);
      return Promise.reject(error);
    }

    config._authRetried = true;
    const replayAllowed = ["get", "head", "options"].includes((config.method || "get").toLowerCase())
      || error.response.data?.rejectedBeforeExecution === true;
    try {
      // Late failures from the previous credential generation must not start another refresh.
      if (inFlight || config._authGeneration === generation) {
        if (!inFlight) {
          inFlight = Promise.resolve().then(refresh).then(() => { generation += 1; })
            .finally(() => { inFlight = null; });
        }
        await inFlight;
      }
    } catch (refreshError) {
      if (config.signal?.aborted || config.cancelToken?.reason) return Promise.reject(new axios.CanceledError());
      if (isCredentialFailure(refreshError)) endSession(refreshError, config);
      return Promise.reject(refreshError);
    }
    if (ended) return Promise.reject(new axios.CanceledError());
    if (!replayAllowed) {
      error.authRecovery = "manual-retry-required";
      return Promise.reject(error);
    }
    if (config.signal?.aborted) return Promise.reject(new axios.CanceledError());
    config.cancelToken?.throwIfRequested();
    return client(config);
  });

  return () => { ended = true; };
}
