// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import Account from "./claude-account-settings.svelte";
import { q, render, settle } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

const mountAccount = (request: (m: never) => Promise<unknown>, o: { envToken?: boolean; onLogin?: () => void } = {}) =>
  (view = render(Account, { active: "", accounts: [{ id: "a", name: "One" }, { id: "b", name: "Two" }], envToken: o.envToken ?? true, request, onResult: () => {}, onError: () => {}, onLogin: o.onLogin ?? (() => {}) }));
const options = () => [...document.querySelectorAll<HTMLElement>('[data-testid="settings-account-option"]')];
const tests = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="settings-account-test"]')];
const results = () => [...document.querySelectorAll<HTMLElement>('[data-testid="settings-account-test-result"]')];

it("Test is only on token rows, 44px below md", () => {
  mountAccount(async () => ({}));
  expect(tests()).toHaveLength(2);
  expect(tests()[0]!.className).toContain("max-md:h-11");
  expect(document.querySelectorAll('[role="radio"]')).toHaveLength(4); // Default, CLI login, two token accounts
});

it("sends the test, disables the row's button with a spinner while pending, then shows the result", async () => {
  let done!: () => void;
  const request = vi.fn(() => new Promise((r) => (done = () => r({}))));
  mountAccount(request);
  tests()[0]!.click();
  await settle();
  expect(request).toHaveBeenCalledWith({ type: "claude.account.test", id: "a" });
  expect(tests()[0]!.disabled).toBe(true);
  expect(tests()[0]!.getAttribute("aria-busy")).toBe("true");
  expect(tests()[0]!.querySelector("svg.animate-spin")).not.toBeNull();
  expect(tests()[1]!.disabled).toBe(false);
  done();
  await settle();
  expect(tests()[0]!.disabled).toBe(false);
  expect(results()).toHaveLength(1);
  expect(results()[0]!.textContent).toBe("Token works");
  expect(results()[0]!.getAttribute("role")).toBe("status");
});

it("a refused token shows the prefixed CLI text as an alert; other errors show the message", async () => {
  const request = vi.fn(async (m: { id: string }) => {
    throw Object.assign(new Error(m.id === "a" ? "401 invalid" : "timed out"), { code: m.id === "a" ? "claude_auth" : "claude_test_failed" });
  });
  mountAccount(request as never);
  tests()[0]!.click();
  await settle();
  tests()[1]!.click();
  await settle();
  expect(results().map((r) => r.textContent)).toEqual(["Token refused: 401 invalid", "timed out"]);
  expect(results()[0]!.getAttribute("role")).toBe("alert");
  expect(results()[0]!.getAttribute("title")).toBe("Token refused: 401 invalid");
});

it("the CLI login button of Settings opens the login", () => {
  const onLogin = vi.fn();
  mountAccount(async () => ({}), { onLogin });
  q("settings-claude-login")!.click();
  expect(onLogin).toHaveBeenCalledOnce();
});

it("picking CLI login sends the account patch, and without a daemon token the default login shows as CLI login", async () => {
  const request = vi.fn(async () => ({}));
  mountAccount(request, { envToken: false });
  expect(options().map((o) => [o.textContent!.trim(), o.getAttribute("aria-checked")])).toEqual([["CLI login", "true"], ["One Token set", "false"], ["Two Token set", "false"]]);
  view!.unmount();
  mountAccount(request);
  options().find((o) => o.textContent!.trim() === "CLI login")!.click();
  await settle();
  expect(request).toHaveBeenCalledWith({ type: "settings.set", patch: { claude: { account: "cli" } } });
});
