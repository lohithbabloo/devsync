import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import axios from "axios";

process.env.REACT_APP_AUTH_MODE = "bff";
window.TextEncoder = require("util").TextEncoder;
window.TextDecoder = require("util").TextDecoder;
Object.defineProperty(window, "crypto", { configurable: true, value: require("crypto").webcrypto });
const calls = [];
let profile;
let failed;
axios.defaults.adapter = async config => {
  calls.push(config);
  if (config.url === "/api/v1/csrf") return { config, status: 200, data: { token: "test" } };
  if (config.url === "/api/v1/user/me" && !profile) {
    throw Object.assign(new Error(), { config, response: { status: 401, data: { code: "SESSION_EXPIRED" } } });
  }
  if (config.method === "post" && !failed) {
    profile = { ...profile, ...JSON.parse(config.data), onboardingComplete: true };
  }
  return { config, status: 200, data: profile };
};
const { MemoryRouter } = require("react-router-dom");
const ProfileFlow = require("./ProfileFlow").default;
const Provider = require("../../contextApi/UserContextProvider").default;
const { beginLogin } = require("../../app/authNavigation");

beforeEach(() => {
  jest.spyOn(console, "info").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  calls.length = 0;
  profile = null;
  failed = false;
});
afterEach(() => jest.restoreAllMocks());

test("expired session waits for a click and keeps a local deep link without refresh", async () => {
  render(<MemoryRouter><Provider><ProfileFlow /></Provider></MemoryRouter>);
  await screen.findByText("Continue with GitHub");
  expect(calls.map(c => c.url)).toEqual(["/api/v1/user/me"]);
  const navigate = jest.fn();
  expect(beginLogin({ navigate })).toBe(false);
  beginLogin({ navigate, force: true, returnTo: window.location.origin + "/api/commits?x=1#file" });
  const url = new URL(navigate.mock.calls[0][0]);
  expect(url.origin).toBe(window.location.origin);
  expect(url.pathname).toBe("/oauth2/authorization/authify");
  expect(url.searchParams.get("returnTo")).toBe("/api/commits?x=1#file");
});

test("saves only a verified profile with CSRF and makes no repository call", async () => {
  profile = { id: "one", onboardingComplete: false };
  render(<MemoryRouter><Provider><ProfileFlow /></Provider></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText("Display name"), { target: { value: "Mira" } });
  failed = true;
  fireEvent.click(screen.getByText("Save profile"));
  await screen.findByRole("alert");
  failed = false;
  await waitFor(() => expect(screen.getByText("Save profile").disabled).toBe(false));
  fireEvent.click(screen.getByText("Save profile"));
  await screen.findByText("Welcome, Mira");
  expect(calls.map(c => c.url)).toEqual(["/api/v1/user/me", "/api/v1/csrf", "/api/v1/user",
    "/api/v1/csrf", "/api/v1/user"]);
  expect(calls[4].headers.get("X-CSRF-TOKEN")).toBe("test");
  expect(calls.every(c => c.baseURL === window.location.origin)).toBe(true);
});
