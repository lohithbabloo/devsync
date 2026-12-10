import axios from "axios";
import baseUrl from "./ApiClient";
import aiBaseUrl from "./AiClientBaseUrl";
import { installRequestLogging, REQUEST_ID_HEADER } from "./requestLogging";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SERVER_ID = "fd9d140c-2650-49af-8d94-481841328025";
const ok = (config) => Promise.resolve({ config, status: 200, headers: {}, data: {} });
let info;
let errorLog;
const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");

beforeAll(() => {
  // This repository's jsdom does not provide Web Crypto.
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: {
    randomUUID: () => require("crypto").randomUUID(),
    getRandomValues: (bytes) => require("crypto").randomFillSync(bytes),
  } });
});

afterAll(() => {
  if (originalCrypto) Object.defineProperty(globalThis, "crypto", originalCrypto);
  else delete globalThis.crypto;
});

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=log-test-csrf; path=/";
  info = jest.spyOn(console, "info").mockImplementation(() => {});
  errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  document.cookie = "XSRF-TOKEN=; max-age=0; path=/";
  jest.restoreAllMocks();
});

test.each([["authify", baseUrl], ["ai", aiBaseUrl]])(
  "%s client assigns different UUIDs to independent concurrent requests",
  async (service, client) => {
    const responses = await Promise.all([
      client.get("/one", { adapter: ok }),
      client.get("/two", { adapter: ok }),
    ]);
    const ids = responses.map((response) => response.config.headers.get(REQUEST_ID_HEADER));
    ids.forEach((id) => expect(id).toMatch(UUID));
    expect(new Set(ids).size).toBe(2);
    expect(info).toHaveBeenCalledWith("API request completed", expect.objectContaining({ service }));
  },
);

test("a replay preserves its ID, while a separate refresh request receives its own ID", async () => {
  const client = axios.create();
  installRequestLogging(client, "authify");
  let originalConfig;
  await expect(client.get("/resource", {
    adapter: (config) => {
      originalConfig = config;
      return Promise.reject(new axios.AxiosError("Expired", "ERR_BAD_REQUEST", config, null,
        { status: 401, headers: {}, config }));
    },
  })).rejects.toThrow("Expired");
  const refresh = await client.post("/refresh", null, { adapter: ok });
  const replay = await client({ ...originalConfig, adapter: ok });
  expect(replay.config.headers.get(REQUEST_ID_HEADER)).toBe(originalConfig.headers.get(REQUEST_ID_HEADER));
  expect(refresh.config.headers.get(REQUEST_ID_HEADER)).not.toBe(originalConfig.headers.get(REQUEST_ID_HEADER));
});

test("header names are case insensitive and invalid IDs are replaced", async () => {
  const preserved = await baseUrl.get("/resource", {
    headers: { "x-request-id": SERVER_ID }, adapter: ok,
  });
  expect(preserved.config.headers.get(REQUEST_ID_HEADER)).toBe(SERVER_ID);
  const replaced = await baseUrl.get("/resource", {
    headers: { "x-request-id": "untrusted-header" }, adapter: ok,
  });
  expect(replaced.config.headers.get(REQUEST_ID_HEADER)).toMatch(UUID);
});

test("UUID fallback works when randomUUID is unavailable", async () => {
  const uuid = globalThis.crypto.randomUUID;
  globalThis.crypto.randomUUID = undefined;
  try {
    const response = await baseUrl.get("/resource", { adapter: ok });
    expect(response.config.headers.get(REQUEST_ID_HEADER)).toMatch(UUID);
  } finally {
    globalThis.crypto.randomUUID = uuid;
  }
});

test("HTTP errors use the validated server ID and log only safe fields", async () => {
  const secret = "sensitive-test-marker";
  let failure;
  const pending = baseUrl.post(`/resource/${secret}?token=${secret}`, { payload: secret }, {
    headers: { Authorization: `Bearer ${secret}`, Cookie: secret },
    adapter: (config) => {
      failure = new axios.AxiosError(secret, "ERR_BAD_RESPONSE", config, null, {
        config, status: 503, headers: { "x-request-id": SERVER_ID }, data: { secret },
      });
      return Promise.reject(failure);
    },
  });
  const caught = await pending.catch((error) => error);
  expect(caught).toBe(failure);
  expect(errorLog).toHaveBeenCalledTimes(1);
  expect(errorLog).toHaveBeenCalledWith("API request failed", {
    service: "authify", requestId: SERVER_ID, method: "POST", status: 503,
    durationMs: expect.any(Number),
  });
  expect(JSON.stringify(errorLog.mock.calls)).not.toContain(secret);
});

test("network errors fall back to the sent ID and remain rejected", async () => {
  await expect(aiBaseUrl.get("/resource", {
    adapter: (config) => Promise.reject(new axios.AxiosError("network details", "ERR_NETWORK", config)),
  })).rejects.toThrow("network details");
  expect(errorLog).toHaveBeenCalledWith("API request failed", expect.objectContaining({
    service: "ai", requestId: expect.stringMatching(UUID), status: null,
  }));
});

test("invalid server headers are not logged and cancellations are not errors", async () => {
  const response = await baseUrl.get("/resource", {
    adapter: (config) => Promise.resolve({ config, status: 200,
      headers: { "x-request-id": "sensitive-invalid-value" }, data: {} }),
  });
  expect(info.mock.calls[0][1].requestId).toBe(response.config.headers.get(REQUEST_ID_HEADER));
  expect(JSON.stringify(info.mock.calls)).not.toContain("sensitive-invalid-value");
  await expect(baseUrl.get("/cancel", {
    adapter: () => Promise.reject(new axios.CanceledError()),
  })).rejects.toBeInstanceOf(axios.CanceledError);
  expect(errorLog).not.toHaveBeenCalled();
});

test("Authify retains credentials and CSRF behavior; AI does not inherit cookies", async () => {
  document.cookie = "XSRF-TOKEN=test%20csrf; path=/";
  try {
    const auth = await baseUrl.get("/resource", { adapter: ok });
    const ai = await aiBaseUrl.get("/resource", { adapter: ok });
    expect(auth.config.withCredentials).toBe(true);
    expect(auth.config.headers.get("X-XSRF-TOKEN")).toBe("test csrf");
    expect(ai.config.withCredentials).toBeUndefined();
    expect(ai.config.headers.has("X-XSRF-TOKEN")).toBe(false);
  } finally {
    document.cookie = "XSRF-TOKEN=; max-age=0; path=/";
  }
});
