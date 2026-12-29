import axios from "axios";
import { installSessionRecovery } from "./authRecovery";
import { installRequestLogging } from "./requestLogging";

function failure(config, code = "ACCESS_TOKEN_EXPIRED", status = 401, rejectedBeforeExecution = true) {
  return new axios.AxiosError("Test failure", "ERR_BAD_RESPONSE", config, null,
    { config, status, headers: {}, data: { code, rejectedBeforeExecution } });
}
const ok = (config) => ({ config, status: 200, headers: {}, data: "ok" });
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const originalCrypto = Object.getOwnPropertyDescriptor(window, "crypto");

beforeAll(() => Object.defineProperty(window, "crypto", { configurable: true,
  value: { randomUUID: () => require("crypto").randomUUID() } }));
afterAll(() => {
  if (originalCrypto) Object.defineProperty(window, "crypto", originalCrypto);
  else delete window.crypto;
});
beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

function setup(adapter, refresh = jest.fn().mockResolvedValue()) {
  const client = axios.create({ baseURL: "http://authify.test/", adapter });
  const reauthenticate = jest.fn();
  installRequestLogging(client, "authify");
  installSessionRecovery(client, { refresh, onAuthenticationRequired: reauthenticate });
  return { client, refresh, reauthenticate };
}

test("concurrent failures share one refresh and replay once with unchanged correlation IDs", async () => {
  const gate = deferred();
  const ids = new Map();
  const counts = new Map();
  const adapter = jest.fn(async (config) => {
    counts.set(config.url, (counts.get(config.url) || 0) + 1);
    const id = config.headers.get("X-Request-ID");
    if (!config._authRetried) { ids.set(config.url, id); throw failure(config); }
    expect(id).toBe(ids.get(config.url));
    return ok(config);
  });
  const { client, refresh, reauthenticate } = setup(adapter, jest.fn(() => gate.promise));
  const routeBefore = window.location.href;
  const pending = Array.from({ length: 8 }, (_, i) => client.get(`/api/v1/test/${i}`));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(refresh).toHaveBeenCalledTimes(1);
  gate.resolve();
  await expect(Promise.all(pending)).resolves.toHaveLength(8);
  expect([...counts.values()]).toEqual(Array(8).fill(2));
  expect(new Set(ids.values()).size).toBe(8);
  expect(reauthenticate).not.toHaveBeenCalled();
  expect(window.location.href).toBe(routeBefore);
});

test("late failure from old credentials uses the completed refresh", async () => {
  const late = deferred();
  const { client, refresh } = setup(async (config) => {
    if (config._authRetried) return ok(config);
    if (config.url.endsWith("late")) await late.promise;
    throw failure(config);
  });
  const pending = client.get("/api/v1/late");
  await client.get("/api/v1/first");
  late.resolve();
  await pending;
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("a failed replay never refreshes or replays again", async () => {
  const adapter = jest.fn(async (config) => { throw failure(config); });
  const { client, refresh, reauthenticate } = setup(adapter);
  await expect(client.get("/api/v1/test")).rejects.toBeInstanceOf(axios.AxiosError);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(adapter).toHaveBeenCalledTimes(2);
  expect(reauthenticate).toHaveBeenCalledTimes(1);
});

test.each(["REFRESH_TOKEN_EXPIRED", "REFRESH_TOKEN_INVALID", "REFRESH_TOKEN_MISSING"])(
  "%s ends the session once for concurrent failures", async (code) => {
    const refreshError = failure({}, code);
    const { client, refresh, reauthenticate } = setup(async (config) => { throw failure(config); },
      jest.fn().mockRejectedValue(refreshError));
    const results = await Promise.allSettled([client.get("/api/v1/a"), client.get("/api/v1/b")]);
    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reauthenticate).toHaveBeenCalledTimes(1);
  },
);

test.each([["ACCESS_DENIED", 403], ["CSRF_INVALID", 403], ["UNKNOWN", 401], ["UPSTREAM_FAILURE", 500]])(
  "%s never triggers recovery", async (code, status) => {
    const { client, refresh, reauthenticate } = setup(async (config) => { throw failure(config, code, status); });
    await expect(client.get("/api/v1/test")).rejects.toBeInstanceOf(axios.AxiosError);
    expect(refresh).not.toHaveBeenCalled();
    expect(reauthenticate).not.toHaveBeenCalled();
  },
);

test.each(["post", "patch", "delete"])("%s replays only an explicitly rejected operation", async (method) => {
  for (const rejected of [true, false]) {
    const adapter = jest.fn(async (config) => {
      if (!config._authRetried) throw failure(config, "ACCESS_TOKEN_EXPIRED", 401, rejected);
      return ok(config);
    });
    const { client, refresh } = setup(adapter);
    const pending = client.request({ method, url: "/api/v1/write", data: { test: "body" } });
    if (rejected) await expect(pending).resolves.toHaveProperty("status", 200);
    else await expect(pending).rejects.toHaveProperty("authRecovery", "manual-retry-required");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(adapter).toHaveBeenCalledTimes(rejected ? 2 : 1);
  }
});

test("refresh/control endpoints and foreign origins cannot recursively recover", async () => {
  const { client, refresh } = setup(async (config) => { throw failure(config); });
  for (const url of ["/auth/v1/refreshToken", "/auth/v1/csrf", "https://untrusted.test/api/v1/data"]) {
    await expect(client.get(url)).rejects.toBeInstanceOf(axios.AxiosError);
  }
  expect(refresh).not.toHaveBeenCalled();
});

test("temporary refresh failure stays on the page and can be retried later", async () => {
  const refresh = jest.fn().mockRejectedValueOnce(new axios.AxiosError("Network unavailable"))
    .mockResolvedValueOnce();
  const { client, reauthenticate } = setup(async (config) => {
    if (!config._authRetried) throw failure(config, "ACCESS_TOKEN_MISSING");
    return ok(config);
  }, refresh);
  await expect(client.get("/api/v1/first")).rejects.toThrow("Network unavailable");
  await expect(client.get("/api/v1/second")).resolves.toHaveProperty("status", 200);
  expect(reauthenticate).not.toHaveBeenCalled();
});

test("a request cancelled during refresh is not replayed", async () => {
  const gate = deferred();
  const adapter = jest.fn(async (config) => { throw failure(config); });
  const { client } = setup(adapter, () => gate.promise);
  const controller = new AbortController();
  const pending = client.get("/api/v1/test", { signal: controller.signal });
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  gate.resolve();
  await expect(pending).rejects.toBeInstanceOf(axios.CanceledError);
  expect(adapter).toHaveBeenCalledTimes(1);
});

test("invalid access credentials require login without attempting refresh", async () => {
  const { client, refresh, reauthenticate } = setup(async (config) => {
    throw failure(config, "ACCESS_TOKEN_INVALID");
  });
  await expect(client.get("/api/v1/test")).rejects.toBeInstanceOf(axios.AxiosError);
  expect(refresh).not.toHaveBeenCalled();
  expect(reauthenticate).toHaveBeenCalledTimes(1);
});

test("HEAD authentication failures recover using the error-code header without a response body", async () => {
  const { client, refresh } = setup(async (config) => {
    if (config._authRetried) return ok(config);
    const error = failure(config);
    error.response.data = "";
    error.response.headers = { "x-auth-error": "ACCESS_TOKEN_EXPIRED" };
    throw error;
  });
  await expect(client.head("/api/v1/test")).resolves.toHaveProperty("status", 200);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("an old delayed failure joins a newer refresh already in flight", async () => {
  const staleGate = deferred();
  const secondRefresh = deferred();
  let secondCompleted = false;
  let staleReplayed = false;
  const refresh = jest.fn().mockResolvedValueOnce().mockImplementationOnce(async () => {
    await secondRefresh.promise;
    secondCompleted = true;
  });
  const { client, reauthenticate } = setup(async (config) => {
    if (!config._authRetried) {
      if (config.url === "/api/v1/stale") await staleGate.promise;
      throw failure(config);
    }
    if (config.url === "/api/v1/stale") {
      staleReplayed = true;
      expect(secondCompleted).toBe(true);
    }
    return ok(config);
  }, refresh);
  const stale = client.get("/api/v1/stale");
  await client.get("/api/v1/first");
  const second = client.get("/api/v1/second");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(refresh).toHaveBeenCalledTimes(2);
  staleGate.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(staleReplayed).toBe(false);
  secondRefresh.resolve();
  await Promise.all([stale, second]);
  expect(reauthenticate).not.toHaveBeenCalled();
});

test("revocation is terminal and never refreshes", async () => {
  const { client, refresh, reauthenticate } = setup(config => Promise.reject(failure(config, "SESSION_REVOKED")));
  await expect(client.get("/api/v1/user/me")).rejects.toBeDefined();
  expect(refresh).not.toHaveBeenCalled();
  expect(reauthenticate).toHaveBeenCalledTimes(1);
});

test("logout during a shared refresh prevents pending write replay", async () => {
  const gate = deferred();
  const started = deferred();
  const adapter = jest.fn(config => Promise.reject(failure(config)));
  const client = axios.create({ baseURL: "http://authify.test/", adapter });
  const stop = installSessionRecovery(client, {
    refresh: () => { started.resolve(); return gate.promise; },
    onAuthenticationRequired: jest.fn(),
  });
  const request = client.post("/api/v1/user", {});
  await started.promise;
  stop();
  gate.resolve();
  await expect(request).rejects.toMatchObject({ code: "ERR_CANCELED" });
  expect(adapter).toHaveBeenCalledTimes(1);
});
