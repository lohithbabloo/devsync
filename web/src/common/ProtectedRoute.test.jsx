import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { Contextprovider } from "../contextApi/ContextProvider";
import baseUrl, { bootstrapSession } from "../app/ApiClient";
import { beginLogin } from "../app/authNavigation";

jest.mock("../app/ApiClient", () => ({ __esModule: true,
  default: { get: jest.fn() }, bootstrapSession: jest.fn() }));
jest.mock("../app/authNavigation", () => ({ beginLogin: jest.fn(), clearLoginAttempt: jest.fn() }));

// React Router 7 requires TextEncoder; the existing jsdom does not supply it.
window.TextEncoder = require("util").TextEncoder;
window.TextDecoder = require("util").TextDecoder;
const { MemoryRouter, useLocation } = require("react-router-dom");
const ProtectedRoute = require("./ProtectedRoute").default;
const UserContextProvider = require("../contextApi/UserContextProvider").default;
const route = "/repo.name/commits/abc1234?branch=feature%2Fone&view=diff#file-2";

function Content() {
  const location = useLocation();
  return <div>{location.pathname + location.search + location.hash}</div>;
}

beforeEach(() => {
  jest.clearAllMocks();
  bootstrapSession.mockResolvedValue("test-csrf");
});

test("direct protected deep links remain intact after authenticated bootstrap", async () => {
  baseUrl.get.mockResolvedValue({ data: { githubUserName: "test-user", userOnboarded: true } });
  render(<MemoryRouter initialEntries={[route]}><UserContextProvider>
    <ProtectedRoute><Content /></ProtectedRoute>
  </UserContextProvider></MemoryRouter>);
  expect(await screen.findByText(route)).toBeTruthy();
  expect(beginLogin).not.toHaveBeenCalled();
  expect(bootstrapSession).toHaveBeenCalledTimes(1);
});

test("an expired session on a direct link starts login with the original query and fragment", async () => {
  baseUrl.get.mockRejectedValue({ response: { status: 401, data: { code: "REFRESH_TOKEN_EXPIRED" } } });
  render(<MemoryRouter initialEntries={[route]}><UserContextProvider>
    <ProtectedRoute><Content /></ProtectedRoute>
  </UserContextProvider></MemoryRouter>);
  await waitFor(() => expect(beginLogin).toHaveBeenCalledWith({ returnTo: window.location.origin + route }));
  expect(screen.queryByText(route)).toBeNull();
  expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeTruthy();
});

test("an unavailable authentication service preserves the route without starting login", async () => {
  baseUrl.get.mockRejectedValue(new Error("Network unavailable"));
  render(<MemoryRouter initialEntries={[route]}><UserContextProvider>
    <ProtectedRoute><Content /></ProtectedRoute>
  </UserContextProvider></MemoryRouter>);
  expect(await screen.findByText("Authentication service unavailable")).toBeTruthy();
  expect(beginLogin).not.toHaveBeenCalled();
});

test("an authenticated route does not redirect during normal rendering", () => {
  render(<MemoryRouter initialEntries={[route]}><Contextprovider.Provider value={{
    user: { githubUserName: "test-user" }, loading: false, authState: "authenticated",
  }}><ProtectedRoute><Content /></ProtectedRoute></Contextprovider.Provider></MemoryRouter>);
  expect(screen.getByText(route)).toBeTruthy();
  expect(beginLogin).not.toHaveBeenCalled();
});
