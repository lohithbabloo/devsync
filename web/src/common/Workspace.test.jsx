import { fireEvent, render, screen } from "@testing-library/react";
import { Contextprovider } from "../contextApi/ContextProvider";

window.TextEncoder = require("util").TextEncoder;
window.TextDecoder = require("util").TextDecoder;
const { MemoryRouter } = require("react-router-dom");
const Workspace = require("./Workspace").default;

function show(user, path = "/") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Contextprovider.Provider value={{ user }}>
        <Workspace>Page content</Workspace>
      </Contextprovider.Provider>
    </MemoryRouter>
  );
}

test("signed-out pages have no account information or theme switch", () => {
  show(null);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("account details are disclosed on demand and dismiss on Escape or outside click", () => {
  show({ userName: "Test", githubUserName: "example", email: "test@example.com", userOnboarded: true });
  const trigger = screen.getByRole("button", { name: "Account details" });
  expect(screen.queryByText("test@example.com")).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByText("test@example.com")).toBeTruthy();
  expect(screen.getByText("example")).toBeTruthy();
  expect(screen.getByText("Test")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger);
  fireEvent.pointerDown(screen.getByRole("main"));
  expect(screen.queryByText("test@example.com")).toBeNull();
});

test("commit breadcrumbs preserve repository names and missing account fields are omitted", () => {
  show({ githubUserName: "example" }, "/repo.name/commits/abcdef012345");
  expect(screen.getByRole("link", { name: "repo.name" }).getAttribute("href")).toBe("/repo.name/commits");
  expect(screen.getByRole("link", { name: "Repositories" }).getAttribute("href")).toBe("/");
  expect(screen.getByText("abcdef0")).toBeTruthy();
  fireEvent.click(screen.getByRole("button"));
  expect(screen.queryByText("Email address")).toBeNull();
});
