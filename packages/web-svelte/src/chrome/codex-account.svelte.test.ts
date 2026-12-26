// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { CodexAccountResult } from "@claude-ui/protocol";
import Account from "./codex-account.svelte";
import { q, render, settle, typeInto } from "./settings-test-utils.svelte";

const onDaemonMachine = vi.hoisted(() => vi.fn(() => true));
vi.mock("@web/open-external-menu.ts", () => ({ onDaemonMachine }));

const OUT: CodexAccountResult = { account: { state: "signedOut" } };
const ALICE: CodexAccountResult = { account: { state: "chatgpt", email: "alice@example.com", plan: "plus" } };
const DEVICE = { loginId: "l1", url: "https://auth.example.com/device", code: "ABCD-1234" };
let view: ReturnType<typeof render> | undefined;
let calls: any[] = [];
const tab = { opener: 1 as unknown, location: { href: "" }, close: vi.fn() };
afterEach(() => {
  view?.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
  onDaemonMachine.mockReturnValue(true);
  tab.location.href = "";
});

/** `answers`: per message type a value, or a function of the message. */
async function show(answers: Record<string, unknown>, remote = false) {
  calls = [];
  vi.spyOn(window, "open").mockReturnValue(tab as never);
  const request = async (m: any) => {
    calls.push(m);
    const a = answers[m.type];
    return typeof a === "function" ? a(m) : a;
  };
  view = render(Account, { request, remote, pushed: undefined as CodexAccountResult | undefined, running: undefined as boolean | undefined, onChanged: undefined as (() => void) | undefined });
  await settle();
}
const push = async (r: CodexAccountResult) => {
  (view!.props as any).pushed = r;
  await settle();
};
const click = async (id: string) => {
  const el = q(id)!;
  el.focus();
  el.click();
  await settle();
};
const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, " ").trim();
const method = async (m: string) => {
  (document.querySelector(`[data-testid="settings-codex-method"][value="${m}"]`) as HTMLInputElement).click();
  await settle();
};
const sent = (type: string) => calls.filter((c) => c.type === type);

it.each<[string, CodexAccountResult, string, boolean]>([
  ["signed out", OUT, "Not signed in", false],
  ["ChatGPT", ALICE, "Signed in with ChatGPT as alice@example.com (Plus)", true],
  ["ChatGPT without details", { account: { state: "chatgpt" } }, "Signed in with ChatGPT", true],
  ["an API key", { account: { state: "apiKey" } }, "Signed in with an API key", true],
  ["a provider without a login", { account: { state: "provider" } }, "The configured model provider needs no sign-in.", false],
  ["another login", { account: { state: "other" } }, "Signed in with another method", false],
])("names the state as text: %s", async (_name, answer, shown, signOut) => {
  await show({ "codex.account": answer });
  expect(text("settings-codex-account-state")).toBe(shown);
  expect(!!q("settings-codex-logout")).toBe(signOut);
  expect(!!q("settings-codex-login")).toBe(answer === OUT);
});

it("a Codex that started or ended after the first answer does not stand next to the other state in the line above", async () => {
  let state: CodexAccountResult = { account: { state: "stopped" } };
  await show({ "codex.account": () => state });
  const onChanged = vi.fn(() => void ((view!.props as any).running = state !== STOPPED));
  const STOPPED = state;
  Object.assign(view!.props as any, { onChanged });
  // The line above says that it runs.
  state = OUT;
  (view!.props as any).running = true;
  await settle();
  expect(text("settings-codex-account-state")).toBe("Not signed in");
  // A push says that it ended: the line above is asked again.
  state = STOPPED;
  await push(STOPPED);
  expect(onChanged).toHaveBeenCalled();
  expect((view!.props as any).running).toBe(false);
  expect(text("settings-codex-account-state")).toBe("Codex is not running.");
  const n = calls.length;
  await settle();
  expect(calls).toHaveLength(n);
});

it("a stopped Codex is started only by Show account; a failure has Try again", async () => {
  let fail = true;
  await show({ "codex.account": (m: any) => (!m.start ? { account: { state: "stopped" } } : fail ? Promise.reject(new Error("Codex did not start: no output")) : OUT) });
  expect(text("settings-codex-account-state")).toBe("Codex is not running.");
  expect(calls).toEqual([{ type: "codex.account" }]);
  await click("settings-codex-account-show");
  expect(q("settings-codex-account-error")!.getAttribute("role")).toBe("alert");
  expect(text("settings-codex-account-error")).toBe("Codex did not start: no output");
  fail = false;
  expect(text("settings-codex-account-show")).toBe("Try again");
  await click("settings-codex-account-show");
  expect(text("settings-codex-account-state")).toBe("Not signed in");
});

it("signs in with a code: address, code, then the account; focus follows", async () => {
  await show({ "codex.account": OUT, "codex.login": DEVICE });
  await method("device");
  await click("settings-codex-login");
  expect(sent("codex.login")).toEqual([{ type: "codex.login", method: "device" }]);
  expect(window.open).not.toHaveBeenCalled();
  expect(text("settings-codex-code")).toBe("ABCD-1234");
  expect(q<HTMLAnchorElement>("settings-codex-login-link")!.href).toBe(DEVICE.url);
  expect(q("settings-codex-login-wait")!.getAttribute("role")).toBe("status");
  expect(document.activeElement).toBe(q("settings-codex-login-link"));
  await push({ ...ALICE, login: { id: "l1", ok: true } });
  expect(text("settings-codex-account-state")).toContain("alice@example.com");
  expect(q("settings-codex-code")).toBeNull();
  expect(document.activeElement).toBe(q("settings-codex-logout"));
});

it("a page that was asleep when the sign-in ended learns it by asking", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let now: CodexAccountResult = OUT;
  await show({ "codex.account": () => now, "codex.login": DEVICE });
  await method("device");
  await click("settings-codex-login");
  now = { ...OUT, login: { id: "l1" } };
  vi.advanceTimersByTime(6_000);
  await settle();
  expect(q("settings-codex-code")).not.toBeNull();
  now = { ...ALICE, login: { id: "l1", ok: true } };
  vi.advanceTimersByTime(6_000);
  await settle();
  expect(text("settings-codex-account-state")).toContain("alice@example.com");
  // The daemon restarted: it knows no sign-in.
  view!.unmount();
  now = OUT;
  await show({ "codex.account": () => now, "codex.login": DEVICE });
  await method("device");
  await click("settings-codex-login");
  now = { account: { state: "stopped" } };
  vi.advanceTimersByTime(6_000);
  await settle();
  expect(text("settings-codex-login-error")).toBe("The sign-in failed: it was interrupted.");
});

it("Cancel ends the wait and tells the daemon", async () => {
  await show({ "codex.account": OUT, "codex.login": DEVICE, "codex.loginCancel": {} });
  await method("device");
  await click("settings-codex-login");
  await click("settings-codex-login-cancel");
  // The daemon's answer comes before the wait is off the screen.
  await push({ ...OUT, login: { id: "l1", ok: false, error: "The sign-in was cancelled." } });
  await new Promise((r) => setTimeout(r, 200));
  await settle();
  expect(sent("codex.loginCancel")).toEqual([{ type: "codex.loginCancel", loginId: "l1" }]);
  expect(q("settings-codex-code")).toBeNull();
  expect(q("settings-codex-login-error")).toBeNull();
  expect(document.activeElement).toBe(q("settings-codex-login"));
});

it("the browser sign-in opens the page in a tab made by the click; an unsafe address is not opened", async () => {
  let url = "https://auth.example.com/authorize?state=x";
  await show({ "codex.account": OUT, "codex.login": () => ({ loginId: "l1", url }) });
  await click("settings-codex-login");
  expect(sent("codex.login")).toEqual([{ type: "codex.login", method: "browser" }]);
  expect(tab.location.href).toBe(url);
  expect(tab.opener).toBeNull();
  await push({ ...OUT, login: { id: "l1", ok: false, error: "The page was closed" } });
  expect(q("settings-codex-login-error")!.getAttribute("role")).toBe("alert");
  expect(text("settings-codex-login-error")).toBe("The sign-in failed: The page was closed");
  expect(text("settings-codex-login")).toBe("Try again");
  tab.location.href = "";
  url = "javascript:alert(1)";
  await click("settings-codex-login");
  expect(tab.location.href).toBe("");
  expect(q("settings-codex-login-link")).toBeNull();
  expect(q("settings-codex-login-error")).not.toBeNull();
});

it.each([
  ["a browser elsewhere", false, false],
  ["Codex on a Side", true, true],
])("%s: the browser sign-in is not offered and the code is chosen", async (_name, onMachine, remote) => {
  onDaemonMachine.mockReturnValue(onMachine);
  await show({ "codex.account": OUT, "codex.login": DEVICE }, remote);
  expect([...document.querySelectorAll<HTMLInputElement>('[data-testid="settings-codex-method"]')].map((e) => [e.value, e.checked])).toEqual([["device", true], ["apiKey", false]]);
});

it("the API key leaves the field when it is sent, also when it is refused", async () => {
  let refuse = true;
  await show({ "codex.account": OUT, "codex.login": () => (refuse ? Promise.reject(new Error("Codex refused the request: Incorrect API key provided: [redacted].")) : { account: { state: "apiKey" } }) });
  await method("apiKey");
  const field = () => q<HTMLInputElement>("settings-codex-key")!;
  expect([field().type, field().autocomplete]).toEqual(["password", "off"]);
  await click("settings-codex-login");
  expect(text("settings-codex-key-error")).toBe("Enter the API key");
  expect(document.activeElement).toBe(field());
  typeInto(field(), "sk-test-1234567890");
  await click("settings-codex-login");
  expect(sent("codex.login")).toEqual([{ type: "codex.login", method: "apiKey", key: "sk-test-1234567890" }]);
  expect(field().value).toBe("");
  expect(text("settings-codex-login-error")).toContain("Incorrect API key");
  refuse = false;
  typeInto(field(), "sk-test-1234567890");
  await click("settings-codex-login");
  expect(text("settings-codex-account-state")).toBe("Signed in with an API key");
  expect(document.body.innerHTML).not.toContain("sk-test-1234567890");
});

it("signs out only after the question; a refusal is shown", async () => {
  let busy = true;
  await show({ "codex.account": ALICE, "codex.logout": () => (busy ? Promise.reject(new Error("A Codex session is running. Stop it first.")) : OUT) });
  await click("settings-codex-logout");
  expect(sent("codex.logout")).toEqual([]);
  await click("settings-codex-logout-confirm");
  expect(text("settings-codex-account-error")).toBe("A Codex session is running. Stop it first.");
  busy = false;
  await click("settings-codex-logout");
  await click("settings-codex-logout-confirm");
  expect(text("settings-codex-account-state")).toBe("Not signed in");
  expect(q("settings-codex-account-error")).toBeNull();
});

it("the login of another page updates the line", async () => {
  await show({ "codex.account": OUT });
  await push(ALICE);
  expect(text("settings-codex-account-state")).toContain("alice@example.com");
});

/** As the Settings dialog around the block: a focused button that goes away gives the focus to the dialog's first button. */
function trap() {
  const other = document.body.insertBefore(document.createElement("button"), document.body.firstChild);
  const watch = new MutationObserver(() => document.activeElement === document.body && other.focus());
  watch.observe(document.body, { childList: true, subtree: true });
  return { other, end: () => (watch.disconnect(), other.remove()) };
}

it.each<["push first" | "answer first", "sign-out" | "API key"]>([
  ["push first", "sign-out"],
  ["answer first", "sign-out"],
  ["push first", "API key"],
  ["answer first", "API key"],
])("the focus stays in the block, %s: %s", { tags: ["regression"] }, async (order, what) => {
  const key = what === "API key";
  const [from, to] = key ? [OUT, { account: { state: "apiKey" } } as CodexAccountResult] : [ALICE, OUT];
  let answer!: (r: CodexAccountResult) => void;
  const reply = () => new Promise<CodexAccountResult>((r) => (answer = r));
  await show({ "codex.account": from, "codex.logout": reply, "codex.login": reply });
  const t = trap();
  if (key) {
    await method("apiKey");
    typeInto(q<HTMLInputElement>("settings-codex-key")!, "sk-test-1234567890");
    await click("settings-codex-login");
  } else {
    await click("settings-codex-logout");
    await click("settings-codex-logout-confirm");
  }
  const steps = [() => push(to), async () => (answer(to), await settle())];
  for (const step of order === "push first" ? steps : steps.reverse()) {
    await step();
    expect(document.activeElement).toBe(q(key ? "settings-codex-logout" : "settings-codex-login"));
  }
  // The user is elsewhere: a push does not take the focus.
  t.other.focus();
  await push(from);
  expect(document.activeElement).toBe(t.other);
  t.end();
});

it("a sign-in on another page clears the failure of this one", { tags: ["regression"] }, async () => {
  await show({ "codex.account": OUT, "codex.login": DEVICE });
  await method("device");
  await click("settings-codex-login");
  await push({ ...OUT, login: { id: "l1", ok: false, error: "Another sign-in was started." } });
  expect(q("settings-codex-login-error")).not.toBeNull();
  await push({ ...ALICE, login: { id: "l2", ok: true } });
  expect(text("settings-codex-account-state")).toContain("alice@example.com");
  expect(q("settings-codex-login-error")).toBeNull();
});

it("a sign-in that is told before its account waits for the account, at most 15 s", { tags: ["regression"] }, async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  const done = { ...OUT, login: { id: "l1", ok: true } };
  await show({ "codex.account": () => (sent("codex.login").length ? done : OUT), "codex.login": DEVICE });
  await method("device");
  await click("settings-codex-login");
  await push(done);
  expect(q("settings-codex-login-wait")).not.toBeNull();
  await push(ALICE);
  expect(text("settings-codex-account-state")).toContain("alice@example.com");
  expect(q("settings-codex-login-wait")).toBeNull();
  expect(document.activeElement).toBe(q("settings-codex-logout"));

  await push(OUT);
  await click("settings-codex-login");
  await push({ ...done });
  for (let i = 0; i < 3; i++) (vi.advanceTimersByTime(5_000), await settle());
  expect(text("settings-codex-login-error")).toBe("The sign-in failed: it was interrupted.");
});
