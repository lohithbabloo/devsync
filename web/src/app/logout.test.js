import axios from "axios";

const originalAdapter = axios.defaults.adapter;
const requests = [];
let status = 204;
let logout;

beforeAll(() => {
  Object.defineProperty(window, "crypto", { configurable: true,
    value: { randomUUID: () => require("crypto").randomUUID() } });
  axios.defaults.adapter = async config => {
    requests.push(config);
    if (config.method === "get") return { status: 200, config, data: { token: "test-csrf" } };
    return { status, config, data: {} };
  };
  logout = require("./ApiClient").logout;
});
afterAll(() => { axios.defaults.adapter = originalAdapter; });
beforeEach(() => {
  status = 204;
  requests.length = 0;
  window.localStorage.clear();
  jest.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test.each([[false, "/auth/v1/logout"], [true, "/api/v1/user/logout-all"]])(
  "posts CSRF-protected logout for all devices = %s", async (all, path) => {
    const listener = jest.fn();
    window.addEventListener("devsync:signed-out", listener);
    await logout(all);
    expect(requests.map(r => r.url)).toEqual(["/auth/v1/csrf", path]);
    expect(requests[1]).toMatchObject({ method: "post", withCredentials: true });
    expect(requests[1].headers.get("X-XSRF-TOKEN")).toBe("test-csrf");
    expect(requests[1].headers.get("X-Request-ID")).toBeTruthy();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("devsync:logout")).toBeTruthy();
    window.removeEventListener("devsync:signed-out", listener);
  }
);

test("unexpected success page is not treated as confirmed logout", async () => {
  status = 200;
  await expect(logout()).rejects.toThrow("not confirmed");
  expect(window.localStorage.getItem("devsync:logout")).toBeNull();
});

test("disconnect uses the protected API and clears the local session on 204", async () => {
  await require("./ApiClient").disconnectGithub();
  expect(requests.map(r => r.url)).toEqual(["/auth/v1/csrf", "/api/v1/github/disconnect"]);
  expect(requests[1].headers.get("X-XSRF-TOKEN")).toBe("test-csrf");
  expect(requests[1].method).toBe("post");
  expect(window.localStorage.getItem("devsync:logout")).toBeTruthy();
});
