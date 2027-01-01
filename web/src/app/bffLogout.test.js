import { bffLogout } from "./bffLogout";
import { LOGOUT_KEY } from "./authNavigation";

const original = global.fetch;
beforeEach(() => {
  window.localStorage.clear();
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ token: "fixture" }) });
});
afterEach(() => { global.fetch = original; });

test("local logout broadcasts after confirmation without storing the credential", async () => {
  global.fetch.mockResolvedValueOnce({ status: 204 });
  await bffLogout();
  expect(global.fetch).toHaveBeenLastCalledWith("/api/v1/logout", expect.objectContaining({
    method: "POST", headers: { "X-CSRF-TOKEN": "fixture" },
  }));
  expect(window.localStorage.getItem(LOGOUT_KEY)).toMatch(/^\d+$/);
});

test("outage leaves the local session intact", async () => {
  global.fetch.mockResolvedValueOnce({ status: 503 });
  await expect(bffLogout({ sso: true })).rejects.toThrow("not confirmed");
  expect(window.localStorage.getItem(LOGOUT_KEY)).toBeNull();
});

test("never navigates to an untrusted confirmation page", async () => {
  global.fetch.mockResolvedValueOnce({ status: 200, json: async () => ({
    confirmationUrl: "https://example.invalid/connect/logout",
  }) });
  await expect(bffLogout({ sso: true })).rejects.toThrow("Invalid logout destination");
});
