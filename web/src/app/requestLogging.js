import axios from "axios";

export const REQUEST_ID_HEADER = "X-Request-ID";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRequestId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function newRequestId() {
  if (typeof window.crypto?.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  // Web Crypto fallback for browsers/test environments without randomUUID.
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function logFields(config, response, service) {
  const responseId = axios.AxiosHeaders.from(response?.headers).get(REQUEST_ID_HEADER);
  const sentId = axios.AxiosHeaders.from(config?.headers).get(REQUEST_ID_HEADER);
  const method = config?.method?.toUpperCase();
  return {
    service,
    requestId: isRequestId(responseId) ? responseId : isRequestId(sentId) ? sentId : undefined,
    method: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method)
      ? method
      : "UNKNOWN",
    status: Number.isInteger(response?.status) ? response.status : null,
    durationMs: config?._requestStartedAt === undefined
      ? null
      : Math.max(0, Math.round(performance.now() - config._requestStartedAt)),
  };
}

export function installRequestLogging(client, service) {
  client.interceptors.request.use((config) => {
    config.headers = axios.AxiosHeaders.from(config.headers);
    const existing = config.headers.get(REQUEST_ID_HEADER);
    // Axios preserves config.headers on replay. A fresh call receives a new UUID.
    config.headers.set(REQUEST_ID_HEADER, isRequestId(existing) ? existing : newRequestId());
    config._requestStartedAt = performance.now();
    return config;
  });

  client.interceptors.response.use(
    (response) => {
      console.info("API request completed", logFields(response.config, response, service));
      return response;
    },
    (error) => {
      if (!axios.isCancel(error)) {
        // Never log the Axios error/config, URL, headers, body or provider message.
        console.error("API request failed", logFields(error.config, error.response, service));
      }
      return Promise.reject(error);
    },
  );
}
