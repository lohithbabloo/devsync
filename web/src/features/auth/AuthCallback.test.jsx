import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import baseUrl, { bootstrapSession } from "../../app/ApiClient";
import { beginLogin } from "../../app/authNavigation";

jest.mock("../../app/ApiClient", () => ({
  __esModule: true, default: { get: jest.fn() }, bootstrapSession: jest.fn(),
}));
jest.mock("../../app/authNavigation", () => ({
  beginLogin: jest.fn(), clearLoginAttempt: jest.fn(),
}));

window.TextEncoder = require("util").TextEncoder;
window.TextDecoder = require("util").TextDecoder;
const { MemoryRouter } = require("react-router-dom");
const AuthCallback = require("./AuthCallback").default;
const UserContextProvider = require("../../contextApi/UserContextProvider").default;

function home() {
  render(<MemoryRouter><UserContextProvider><AuthCallback /></UserContextProvider></MemoryRouter>);
}

const signIn = () => screen.getByRole("button", { name: "Continue with GitHub" });
const signedOut = { response: { status: 401, data: { code: "AUTHENTICATION_REQUIRED" } } };

beforeEach(() => {
  jest.resetAllMocks();
  bootstrapSession.mockResolvedValue("test-csrf");
  beginLogin.mockReturnValue(true);
});

test("offline startup shows the public page and errors only on explicit sign-in", async () => {
  bootstrapSession.mockRejectedValue(new Error("Offline"));
  await act(async () => { home(); });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(signIn());
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(beginLogin).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Back to home"));
  expect(signIn()).toBeTruthy();
  expect(bootstrapSession).toHaveBeenCalledTimes(2);
});

test("login joins a pending check, then retry starts OAuth once after recovery", async () => {
  let reject;
  bootstrapSession.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  home();
  const button = signIn();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  expect(bootstrapSession).toHaveBeenCalledTimes(1);
  reject(new Error("Offline"));
  await screen.findByRole("alert");
  baseUrl.get.mockRejectedValueOnce(signedOut);
  fireEvent.click(screen.getByText("Retry"));
  await waitFor(() => expect(beginLogin).toHaveBeenCalledTimes(1));
  expect(beginLogin).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
});

test("Authify can go offline after a signed-out homepage loads", async () => {
  baseUrl.get.mockRejectedValueOnce(signedOut).mockRejectedValueOnce(new Error("Offline"));
  await act(async () => { home(); });
  fireEvent.click(signIn());
  await screen.findByRole("alert");
  expect(beginLogin).not.toHaveBeenCalled();
});

test("a restored session opens the dashboard without starting OAuth", async () => {
  baseUrl.get.mockResolvedValueOnce({ data: { userOnboarded: true } }).mockResolvedValueOnce({ data: [] });
  home();
  await screen.findByText("No repositories yet");
  expect(beginLogin).not.toHaveBeenCalled();
});
