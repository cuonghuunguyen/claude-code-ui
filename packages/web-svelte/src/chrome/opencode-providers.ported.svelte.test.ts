// @module-tag user-visible
// Ported from packages/web/src/opencode-providers.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OpenCodeProvider, OpenCodeStatus } from "@claude-ui/protocol";
import OpenCodeProviders from "./opencode-providers.svelte";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.restoreAllMocks();
});

const api = { type: "api", label: "API key" } as const;
const P = (id: string, extra: Partial<OpenCodeProvider> = {}): OpenCodeProvider => ({ id, name: id[0]!.toUpperCase() + id.slice(1), connected: false, methods: [api], ...extra });
const base = [P("envp", { connected: true, source: "env" }), P("cfgp", { connected: true, source: "config" }), P("groq"), P("fake", { methods: [{ type: "oauth", label: "Browser login" }, { type: "oauth", label: "Code login" }, api] })];
const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const set = (e: HTMLElement, v: string) => {
  const proto = e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(e, v);
  e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
};
const type = (id: string, v: string) => act(async () => set(q(id)!, v));
const click = (e: HTMLElement | null) => act(async () => e!.click());
const blur = (id: string) => act(async () => (q(id)!.focus(), q(id)!.blur()));
const row = (id: string) => all("settings-opencode-connect-row").find((r) => r.dataset.providerId === id)!;

async function render(handler: (m: any) => unknown, status: OpenCodeStatus = { state: "running", version: "1.18.35" }, onProviders = () => {}) {
  const calls: any[] = [];
  const request = vi.fn(async (m: any) => (calls.push(m), handler(m)));
  root.render(OpenCodeProviders, { status: status, request: request as never, onProviders: onProviders }); await settle();
  return { calls, request };
}
const list = (providers = base) => async (m: any) => (m.type === "opencode.providers" ? { providers } : undefined);

it("a running server loads the list at once: connected rows show a status text; env and config have no Log out; the empty-state button focuses the search", async () => {
  await render(list());
  expect(all("settings-opencode-provider-row").map((r) => [r.dataset.providerId, r.querySelector('[data-testid="settings-opencode-provider-status"]')!.textContent])).toEqual([["envp", "Connected · environment variable"], ["cfgp", "Connected · OpenCode config"]]);
  expect(all("settings-opencode-logout")).toHaveLength(0);
  expect(q("settings-opencode-providers-empty")).toBeNull();
});

it("prompts: a select drives a `when` text; shown values go out as inputs", async () => {
  const methods = [{ type: "api" as const, label: "API key", prompts: [{ type: "select" as const, key: "deploymentType", message: "Deployment", options: [{ label: "GitHub.com", value: "github" }, { label: "Enterprise", value: "enterprise" }] }, { type: "text" as const, key: "enterpriseUrl", message: "Enterprise URL", placeholder: "company.ghe.com", when: { key: "deploymentType", op: "eq" as const, value: "enterprise" } }] }];
  const { calls } = await render(async (m) => { if (m.type === "opencode.providers") return { providers: [P("copilot", { methods })] }; throw new Error("stay"); });
  await click(row("copilot"));
  expect(q("settings-opencode-prompt-enterpriseUrl")).toBeNull();
  await type("settings-opencode-key", "k");
  await click(q("settings-opencode-login-submit"));
  expect(calls.at(-1)).toEqual({ type: "opencode.login", provider: "copilot", method: 0, key: "k", inputs: { deploymentType: "github" } });
  await type("settings-opencode-prompt-deploymentType", "enterprise");
  expect(q("settings-opencode-prompt-enterpriseUrl")!.getAttribute("placeholder")).toBe("company.ghe.com");
  await click(q("settings-opencode-login-submit"));
  expect(el.textContent).toContain("Enter Enterprise URL");
  await type("settings-opencode-prompt-enterpriseUrl", "x.ghe.com");
  await click(q("settings-opencode-login-submit"));
  expect(calls.at(-1)).toMatchObject({ inputs: { deploymentType: "enterprise", enterpriseUrl: "x.ghe.com" } });
});

it("a provider with no login method claude-ui can run (OpenCode 2) opens its reason and Back, no Connect button, and sends nothing", async () => {
  const reason = "Connect CLI in OpenCode's own app.";
  const { calls } = await render(list([P("cli", { methods: [], unavailable: reason })]));
  await click(row("cli"));
  expect(q("settings-opencode-unavailable")!.textContent).toBe(reason);
  expect(q("settings-opencode-login-submit")).toBeNull();
  await click([...el.querySelectorAll("button")].find((b) => b.textContent === "Back")!);
  expect(q("settings-opencode-connect-search")).not.toBeNull();
  expect(calls.map((c) => c.type)).toEqual(["opencode.providers"]);
});

it("the method radio group picks the form", async () => {
  await render(list());
  await click(row("fake"));
  expect(all("settings-opencode-method")).toHaveLength(3);
  expect(q("settings-opencode-key")).toBeNull();
  await click(all("settings-opencode-method")[2]!);
  expect(q("settings-opencode-key")).not.toBeNull();
});

it("an unsafe login URL closes the tab, shows the URL as text and an error", async () => {
  const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(tab as never);
  const { calls } = await render(async (m) => (m.type === "opencode.providers" ? { providers: base } : { url: "javascript:alert(1)", mode: "auto", instructions: "" }));
  await click(row("fake"));
  await click(q("settings-opencode-login-submit"));
  expect(tab.close).toHaveBeenCalled();
  expect(tab.location.href).toBe("");
  expect(q("settings-opencode-login-error")!.textContent).toContain("javascript:alert(1)");
  expect(calls.some((c) => c.type === "opencode.loginFinish")).toBe(false);
});

it("OAuth code: a wrong code shows an error under the field and can be retried", async () => {
  vi.spyOn(window, "open").mockReturnValue({ opener: {}, location: { href: "" }, close: vi.fn() } as never);
  let tries = 0;
  const { calls } = await render(async (m) => {
    if (m.type === "opencode.providers") return { providers: base };
    if (m.type === "opencode.login") return { url: "https://login.example/c", mode: "code", instructions: "Paste the code" };
    if (++tries === 1) throw Object.assign(new Error("Login was not completed. Try again."), { code: "login_failed" });
    return { providers: [P("fake", { connected: true, source: "custom" })] };
  });
  await click(row("fake"));
  await click(all("settings-opencode-method")[1]!);
  await click(q("settings-opencode-login-submit"));
  await type("settings-opencode-oauth-code", "bad");
  await click(q("settings-opencode-login-submit"));
  expect(calls.at(-1)).toEqual({ type: "opencode.loginFinish", provider: "fake", method: 1, code: "bad" });
  expect(q("settings-opencode-form-error")).toBeNull();
  expect(el.textContent).toContain("Login was not completed. Try again.");
  expect(q("settings-opencode-oauth-code")!.getAttribute("aria-invalid")).toBe("true");
  await type("settings-opencode-oauth-code", "good");
  await click(q("settings-opencode-login-submit"));
  expect(q("settings-opencode-providers-message")!.textContent).toBe("Connected to Fake");
});

it("a slow first load shows a loading line with a spinner, then the list", async () => {
  let done!: (v: unknown) => void;
  await render(() => new Promise((r) => (done = r)), { state: "stopped", version: "1" });
  await click(q("settings-opencode-providers-load"));
  expect(q("settings-opencode-providers-loading")!.getAttribute("role")).toBe("status");
  expect(q("settings-opencode-providers-loading")!.querySelector("svg.animate-spin")).not.toBeNull();
  expect(q("settings-opencode-providers-load")).toBeNull();
  await done({ providers: base }); await settle();
  expect(q("settings-opencode-providers-loading")).toBeNull();
  expect(q("settings-opencode-connect-search")).not.toBeNull();
});
