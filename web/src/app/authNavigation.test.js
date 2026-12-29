import { beginLogin, clearLoginAttempt, safeReturnTo, consumeLoginReturn, LOGIN_RETURN_PARAM } from "./authNavigation";

beforeEach(() => { window.sessionStorage.clear(); clearLoginAttempt(); });

test("preserves supported deep links with query strings and fragments", () => {
  const target = "http://localhost:3001/repo.name/commits/abc1234?branch=feature%2Fone&view=diff#file-2";
  expect(safeReturnTo(target, "http://localhost:3001")).toBe(target);
});

test.each(["https://evil.test/repo/commits", "//evil.test/repo/commits", "javascript:alert(1)",
  "http://user@localhost:3001/repo/commits", "http://localhost:3001.evil.test/repo/commits",
  "http://localhost:3001/oauth2/authorization/github", "http://localhost:3001/repo%2fother/commits",
  "http://localhost:3001/repo/commits?x=%0d%0aLocation:evil", "http://localhost:3001/\\evil.test"])(
  "rejects malicious or unsupported redirect %s", (candidate) => {
    expect(safeReturnTo(candidate, "http://localhost:3001")).toBe("http://localhost:3001/");
  },
);

test("automatic login is bounded across calls and page reloads; explicit retry is possible", () => {
  const navigate = jest.fn();
  const returnTo = `${window.location.origin}/repo/commits?branch=main#diff`;
  expect(beginLogin({ navigate, returnTo })).toBe(true);
  expect(beginLogin({ navigate, returnTo })).toBe(false);
  window.__devsyncLoginStarted = false; // Simulate reload; sessionStorage survives.
  expect(beginLogin({ navigate, returnTo })).toBe(false);
  expect(beginLogin({ navigate, returnTo, force: true })).toBe(true);
  expect(navigate).toHaveBeenCalledTimes(2);
  const url = new URL(navigate.mock.calls[0][0]);
  expect(url.origin).toBe("http://localhost:8080");
  expect(url.pathname).toBe("/oauth2/authorization/github");
  expect(url.searchParams.get("returnTo")).toBe(`${window.location.origin}/repo/commits?branch=main&${LOGIN_RETURN_PARAM}=1#diff`);
});

test("OAuth return marker prevents loops even when storage is disabled and is removed before routing", () => {
  const original = window.location.href;
  const navigate = jest.fn();
  const get = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage disabled"); });
  const set = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage disabled"); });
  try {
    window.history.replaceState(null, "", `/repo/commits?branch=feature%2Fone&${LOGIN_RETURN_PARAM}=1#file-2`);
    consumeLoginReturn();
    expect(window.location.pathname + window.location.search + window.location.hash)
      .toBe("/repo/commits?branch=feature%2Fone#file-2");
    expect(beginLogin({ navigate })).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(beginLogin({ navigate, force: true })).toBe(true);
  } finally {
    get.mockRestore(); set.mockRestore();
    window.history.replaceState(null, "", original);
  }
});

test("explicit logout suppresses automatic OAuth until sign-in succeeds", () => {
  const navigate = jest.fn();
  window.localStorage.setItem("devsync:logout", "1");
  expect(beginLogin({ navigate })).toBe(false);
  expect(beginLogin({ navigate, force: true })).toBe(true);
  clearLoginAttempt();
  expect(window.localStorage.getItem("devsync:logout")).toBeNull();
});
