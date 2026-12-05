// @module-tag user-visible
import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { OpenCodeProvider, OpenCodeStatus } from "@claude-ui/protocol";
import Providers from "./opencode-providers.svelte";
import { render, settle } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => {
  view?.unmount();
  vi.restoreAllMocks();
});

const api = { type: "api", label: "API key" } as const;
const P = (id: string, extra: Partial<OpenCodeProvider> = {}): OpenCodeProvider => ({ id, name: id[0]!.toUpperCase() + id.slice(1), connected: false, methods: [api], ...extra });
const base = [P("envp", { connected: true, source: "env" }), P("cfgp", { connected: true, source: "config" }), P("groq"), P("fake", { methods: [{ type: "oauth", label: "Browser login" }, { type: "oauth", label: "Code login" }, api] })];
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const type = async (id: string, v: string) => {
  const e = q(id) as HTMLInputElement;
  e.value = v;
  e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  await settle();
};
const click = async (e: HTMLElement | null) => {
  e!.click();
  await settle();
};
const blur = async (id: string) => {
  q(id)!.focus();
  q(id)!.blur();
  await settle();
};
const row = (id: string) => all("settings-opencode-connect-row").find((r) => r.dataset.providerId === id)!;

async function mountProviders(handler: (m: any) => unknown, status: OpenCodeStatus = { state: "running", version: "1.18.35" }, onProviders = () => {}) {
  const calls: any[] = [];
  const request = vi.fn(async (m: any) => (calls.push(m), handler(m)));
  view?.unmount();
  view = render(Providers, { status, request, onProviders });
  await settle();
  return { calls, request };
}
const list = (providers = base) => async (m: any) => (m.type === "opencode.providers" ? { providers } : undefined);

it("a running server loads the list at once: connected rows show a status text; env and config have no Log out", async () => {
  await mountProviders(list());
  expect(all("settings-opencode-provider-row").map((r) => [r.dataset.providerId, r.querySelector('[data-testid="settings-opencode-provider-status"]')!.textContent])).toEqual([["envp", "Connected · environment variable"], ["cfgp", "Connected · OpenCode config"]]);
  expect(all("settings-opencode-logout")).toHaveLength(0);
  expect(q("settings-opencode-providers-empty")).toBeNull();
});

it("with no connected provider the empty state names the free models and its button focuses the search", async () => {
  await mountProviders(list([P("groq")]));
  expect(q("settings-opencode-providers-empty")!.textContent).toContain("No provider connected");
  await click(q("settings-opencode-providers-connect"));
  expect(document.activeElement).toBe(q("settings-opencode-connect-search"));
});

it("a stopped server loads nothing until Show providers; missing hides the block", async () => {
  const onLoaded = vi.fn();
  const calls: any[] = [];
  view = render(Providers, { status: { state: "stopped", version: "1" }, request: async (m: any) => (calls.push(m), { providers: base }), onProviders: () => {}, onLoaded });
  await settle();
  expect(calls).toEqual([]);
  expect(q("settings-opencode-providers")!.textContent).toContain("OpenCode is not running.");
  await click(q("settings-opencode-providers-load"));
  expect(calls).toEqual([{ type: "opencode.providers" }]);
  expect(onLoaded).toHaveBeenCalledTimes(1);
  expect(all("settings-opencode-connect-row").length).toBeGreaterThan(0);
  view.unmount();
  await mountProviders(list(), { state: "missing" });
  expect(q("settings-opencode-providers")).toBeNull();
});

it("search filters not-connected providers by name and id", async () => {
  await mountProviders(list());
  expect(all("settings-opencode-connect-row")).toHaveLength(2);
  await type("settings-opencode-connect-search", "GRO");
  expect(all("settings-opencode-connect-row").map((r) => r.dataset.providerId)).toEqual(["groq"]);
  await type("settings-opencode-connect-search", "zzz");
  expect(all("settings-opencode-connect-row")).toHaveLength(0);
});

it("API key: blur empty and a key with a space show an error under the field; submit sends the key, shows busy, then the connected row and a status line", async () => {
  let done!: (v: unknown) => void;
  const onProviders = vi.fn();
  const { calls } = await mountProviders(async (m) => (m.type === "opencode.providers" ? { providers: base } : new Promise((r) => (done = r))), undefined, onProviders);
  await type("settings-opencode-connect-search", "gro");
  await click(row("groq"));
  expect(document.activeElement).toBe(document.querySelector("h5"));
  expect(q("settings-opencode-key")!.getAttribute("type")).toBe("password");
  expect(q("settings-opencode-key")!.getAttribute("autocomplete")).toBe("off");
  await blur("settings-opencode-key");
  expect(q("settings-opencode-key-error")!.textContent).toBe("Enter the API key");
  expect(q("settings-opencode-key")!.getAttribute("aria-invalid")).toBe("true");
  expect(q("settings-opencode-key")!.getAttribute("aria-describedby")).toBe(q("settings-opencode-key-error")!.id);
  await type("settings-opencode-key", "sk test");
  await blur("settings-opencode-key");
  expect(q("settings-opencode-key-error")!.textContent).toBe("An API key has no spaces");
  await type("settings-opencode-key", "sk-throwaway");
  expect(q("settings-opencode-key-error")).toBeNull();
  await click(q("settings-opencode-login-submit"));
  expect(calls.at(-1)).toEqual({ type: "opencode.login", provider: "groq", method: 0, key: "sk-throwaway" });
  expect(q("settings-opencode-login-submit")!.getAttribute("aria-busy")).toBe("true");
  expect(q("settings-opencode-login-submit")!.querySelector("svg.animate-spin")).not.toBeNull();
  done({ providers: [P("groq", { connected: true, source: "api" }), ...base.filter((p) => p.id !== "groq")] });
  await settle();
  expect(q("settings-opencode-providers-message")!.textContent).toBe("Connected to Groq");
  expect(q("settings-opencode-providers-message")!.getAttribute("role")).toBe("status");
  const r = all("settings-opencode-provider-row").find((x) => x.dataset.providerId === "groq")!;
  expect(r.querySelector('[data-testid="settings-opencode-provider-status"]')!.textContent).toBe("Connected · API key");
  expect((q("settings-opencode-connect-search") as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(r.querySelector('[data-testid="settings-opencode-logout"]'));
  expect(q("settings-opencode-key")).toBeNull();
  expect(onProviders).toHaveBeenCalledTimes(1);
});

it("the keyboard alone connects: provider rows are buttons, the form heading takes focus, Enter in the key field (form submit) sends the login", async () => {
  const { calls } = await mountProviders(async (m) => (m.type === "opencode.providers" ? { providers: base } : { providers: [P("groq", { connected: true, source: "api" })] }));
  await type("settings-opencode-connect-search", "groq");
  expect(row("groq").tagName).toBe("BUTTON");
  await click(row("groq"));
  expect(document.activeElement).toBe(document.querySelector("h5"));
  await type("settings-opencode-key", "sk-throwaway");
  q("settings-opencode-key")!.closest("form")!.requestSubmit();
  await settle();
  expect(calls.at(-1)).toEqual({ type: "opencode.login", provider: "groq", method: 0, key: "sk-throwaway" });
  expect(q("settings-opencode-providers-message")!.textContent).toBe("Connected to Groq");
});

it("a daemon error `key: …` lands under the field; another error shows under the form; the values stay and Connect works again", async () => {
  let n = 0;
  await mountProviders(async (m) => {
    if (m.type === "opencode.providers") return { providers: base };
    throw Object.assign(new Error(++n === 1 ? "key: Enter the API key" : "OpenCode answered 500: boom"), { code: "login_failed" });
  });
  await click(row("groq"));
  await type("settings-opencode-key", "sk-x");
  await click(q("settings-opencode-login-submit"));
  expect(q("settings-opencode-key-error")!.textContent).toBe("Enter the API key");
  await click(q("settings-opencode-login-submit"));
  expect(q("settings-opencode-login-error")!.textContent).toBe("OpenCode answered 500: boom");
  expect(q("settings-opencode-login-error")!.getAttribute("role")).toBe("alert");
  expect((q("settings-opencode-key") as HTMLInputElement).value).toBe("sk-x");
  expect((q("settings-opencode-login-submit") as HTMLButtonElement).disabled).toBe(false);
});

it("OAuth auto: the tab opens before the request, gets the URL, the wait view cancels with loginCancel and the form returns with a status line", async () => {
  const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
  const order: string[] = [];
  vi.spyOn(window, "open").mockImplementation((() => (order.push("open"), tab)) as never);
  let finishRejects!: (e: Error) => void;
  const { calls } = await mountProviders(async (m) => {
    order.push(m.type);
    if (m.type === "opencode.providers") return { providers: base };
    if (m.type === "opencode.login") return { url: "https://login.example/x", mode: "auto", instructions: "Code: ABCD-1234" };
    if (m.type === "opencode.loginFinish") return new Promise((_, rej) => (finishRejects = rej));
    return {};
  });
  await click(row("fake"));
  await click(q("settings-opencode-login-submit"));
  expect(order.slice(-3)).toEqual(["open", "opencode.login", "opencode.loginFinish"]);
  expect(tab.opener).toBeNull();
  expect(tab.location.href).toBe("https://login.example/x");
  expect(q("settings-opencode-connect-form")!.textContent).toContain("Code: ABCD-1234");
  expect(q("settings-opencode-oauth-wait")!.querySelector("svg.animate-spin")).not.toBeNull();
  const a = q("settings-opencode-connect-form")!.querySelector("a")!;
  expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  expect(a.getAttribute("target")).toBe("_blank");
  await click(q("settings-opencode-login-cancel"));
  expect(calls.at(-1)).toEqual({ type: "opencode.loginCancel", provider: "fake" });
  finishRejects(Object.assign(new Error("Login cancelled"), { code: "cancelled" }));
  await new Promise((r) => setTimeout(r, 200));
  flushSync();
  expect(q("settings-opencode-providers-message")!.textContent).toBe("Login cancelled");
  expect(q("settings-opencode-oauth-wait")).toBeNull();
  expect(q("settings-opencode-login-error")).toBeNull();
  expect(q("settings-opencode-login-submit")).not.toBeNull();
});

it("Log out asks first: Cancel sends nothing, confirm sends opencode.logout and shows a status line", async () => {
  const onProviders = vi.fn();
  const { calls } = await mountProviders(async (m) => (m.type === "opencode.providers" ? { providers: [P("groq", { connected: true, source: "api" })] } : { providers: [P("groq")] }), undefined, onProviders);
  await click(q("settings-opencode-logout"));
  expect(document.body.textContent).toContain("Log out of Groq?");
  await click(document.querySelector<HTMLElement>('[data-testid="settings-opencode-logout-cancel"]'));
  expect(calls.map((c) => c.type)).toEqual(["opencode.providers"]);
  await click(q("settings-opencode-logout"));
  await click(document.querySelector<HTMLElement>('[data-testid="settings-opencode-logout-confirm"]'));
  expect(calls.at(-1)).toEqual({ type: "opencode.logout", provider: "groq" });
  expect(q("settings-opencode-providers-message")!.textContent).toBe("Logged out of Groq");
  expect(q("settings-opencode-providers-empty")).not.toBeNull();
  expect(document.activeElement).toBe(document.querySelector("h4"));
  expect(onProviders).toHaveBeenCalledTimes(1);
});
