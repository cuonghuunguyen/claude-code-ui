// @module-tag user-visible
// Ported from packages/web/src/plugins-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { ConfigCapabilities, PluginsListResult } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import PluginsDialog from "./plugins-dialog.svelte";

const LIST: PluginsListResult = {
  installed: [
    { id: "ponytail@ponytail", scope: "user", enabled: true, description: "Lazy senior dev", mcpServers: ["lazy", "docs"], updatable: true },
    { id: "notes@synced", scope: "synced", enabled: false, updatable: false },
  ],
  available: [
    { pluginId: "small@m", name: "small", marketplaceName: "m", official: false, installCount: 12 },
    { pluginId: "big@claude-plugins-official", name: "big", description: "Git helper", marketplaceName: "claude-plugins-official", official: true, sourceUrl: "https://github.com/anthropics/claude-plugins-official/tree/main/plugins/big", installCount: 1234 },
  ],
  marketplaces: [
    { name: "claude-plugins-official", source: "github", repo: "anthropics/claude-plugins-official", official: true },
    { name: "local", source: "directory", path: "/home/me/mk", official: false },
  ],
};
const OK = { reload: { reloaded: 1, failed: [], errorCount: 0 } };

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

type Handler = (msg: Request) => unknown;
async function render(handlers: Record<string, Handler> = {}, props: { reloadFailed?: boolean; sessionId?: string; engine?: "opencode"; config?: ConfigCapabilities } = { sessionId: "s1" }) {
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    const h = handlers[msg.type];
    if (h) return h(msg);
    if (msg.type === "plugins.list") return structuredClone(LIST);
    if (msg.type === "mcp.list") return { servers: [{ name: "plugin:ponytail:lazy", status: "connected" }, { name: "docs", status: "failed", error: "boom" }] };
    if (msg.type.startsWith("plugins.") || msg.type === "marketplace.remove") return OK;
    return {};
  });
  const onClose = vi.fn();
  const onRestarted = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  function Host() {
    let open = $state(true); const set = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    return hx(PluginsDialog, { get open() { return open; }, cwd: "/p", engine: props.engine, config: props.config, sessionId: props.sessionId, reloadFailed: props.reloadFailed, request: request as never, onRestarted: onRestarted, get onClose() { return () => (onClose(), set(false)); } });
  }
  root = createRoot(el);
  root!.render(Host({})); await settle();
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  const text = () => q("plugins-dialog")?.textContent ?? "";
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
  const click = (el: HTMLElement | null | undefined) => act(async () => void el!.click());
  const type = async (el: HTMLElement, v: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  return { calls, q, all, text, button, click, type, onClose, onRestarted };
}

it("the switch and Uninstall are disabled with a pending label while their request runs; a double click sends one request", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const d = await render({ "plugins.setEnabled": async () => (await gate, OK), "plugins.uninstall": async () => (await gate, OK) });
  const sw = d.all("plugin-switch")[0]!;
  // Both clicks in one task: the second sees the state from before the first.
  await (sw.click(), sw.click()); await settle();
  expect(d.calls.filter((c) => c.type === "plugins.setEnabled")).toHaveLength(1);
  expect(sw.getAttribute("aria-label")).toBe("Disabling…");
  expect(sw.getAttribute("aria-disabled")).toBe("true");
  expect(d.q("plugin-pending")!.textContent).toBe("Disabling…");
  // Another plugin stays usable while the first one runs.
  await d.click(d.all("plugin-switch")[1]!);
  expect(d.calls.filter((c) => c.type === "plugins.setEnabled")).toHaveLength(2);
  await release(); await settle();
  expect(d.all("plugin-switch")[0]!.getAttribute("aria-label")).toBe("Enable ponytail@ponytail");
  root!.unmount(); await settle();
  document.body.innerHTML = "";
  const gate2 = new Promise<void>((r) => (release = r));
  const d2 = await render({ "plugins.uninstall": async () => (await gate2, OK) });
  const un = d2.button("Uninstall notes@synced")!;
  await (un.click(), un.click()); await settle();
  expect(d2.calls.filter((c) => c.type === "plugins.uninstall")).toHaveLength(1);
  expect(un.disabled).toBe(true);
  expect(un.getAttribute("aria-label")).toBe("Uninstalling…");
  await release(); await settle();
});

it("with OpenCode the Update of an outdated plugin is sent with the engine (else the Claude handler answers not installed)", async () => {
  const list: PluginsListResult = { installed: [{ id: "old-pkg", scope: "project", enabled: true, updatable: true }], available: [], marketplaces: [] };
  const d = await render({ "plugins.list": () => structuredClone(list), "plugins.update": () => ({ outcome: "ok", message: "updated" }) }, { engine: "opencode", config: OPENCODE, sessionId: "s1" });
  await d.click(d.button("Update plugin"));
  expect(d.calls).toContainEqual({ type: "plugins.update", cwd: "/p", engine: "opencode", pluginId: "old-pkg", scope: "project" });
});

it("explains loading, failure and empty states", async () => {
  let resolve!: (v: unknown) => void;
  const d = await render({ "plugins.list": () => new Promise((r) => (resolve = r)) });
  expect(d.text()).toContain("Loading plugins…");
  await d.click(d.q("plugins-tab-marketplaces"));
  expect(d.text()).toContain("Loading marketplaces…");
  await resolve({ installed: [], available: [], marketplaces: [] }); await settle();
  expect(d.text()).toContain("No marketplaces yet. Add one above.");
  await d.click(d.q("plugins-tab-plugins"));
  expect(d.text()).toContain("No plugins yet. Add a marketplace to find some.");
  root?.unmount(); await settle();
  document.body.innerHTML = "";
  const e = await render({
    "plugins.list": () => {
      throw new Error("Claude CLI timed out after 30s");
    },
  });
  expect(e.text()).toContain("Failed to load plugins: Claude CLI timed out after 30s");
  await e.click(e.q("plugins-tab-marketplaces"));
  expect(e.text()).toContain("Failed to load marketplaces: Claude CLI timed out after 30s");
});

const OPENCODE: ConfigCapabilities = {
  mcpScopes: ["project"],
  mcpTransports: ["stdio", "http"],
  skillStates: ["on", "off"],
  gaps: {
    pluginSwitch: "OpenCode has no switch for a plugin. Uninstall removes it from opencode.json.",
    pluginUpdate: "OpenCode has no update for a plugin.",
    pluginCatalog: "OpenCode has no plugin catalog. Type an npm package or a path.",
    pluginRemoveScope: "Only a plugin listed in the project's opencode.json is removed here.",
    pluginStatus: "OpenCode reports no load result or error for a plugin.",
    marketplaces: "OpenCode has no marketplaces.",
  },
};

it("with OpenCode flags that write the user scope a global plugin has Uninstall, which asks first (its removal cannot be undone here) and removes it only after Uninstall in the confirm", async () => {
  const caps: ConfigCapabilities = { ...OPENCODE, pluginRemoveScopes: ["project", "user"] };
  const list: PluginsListResult = {
    installed: [
      { id: "mine", scope: "project", enabled: true, updatable: false },
      { id: "global-one", scope: "user", enabled: true, updatable: false },
      { id: "file:///p/.opencode/plugins/auto.js", scope: "folder", enabled: true, updatable: false },
    ],
    available: [],
    marketplaces: [],
  };
  const d = await render({ "plugins.list": () => structuredClone(list) }, { engine: "opencode", config: caps, sessionId: "s1" });
  const [, global, folder] = d.all("plugin-installed");
  expect(folder!.querySelector("button")).toBeNull();
  await d.click(d.button("Uninstall global-one"));
  const confirm = d.q("plugin-uninstall-confirm")!;
  expect(confirm.textContent).toContain("Uninstall global-one?");
  expect(confirm.textContent).toContain("Removes it from ~/.config/opencode/opencode.json. Every project loses it.");
  expect(d.calls.some((c) => c.type === "plugins.uninstall")).toBe(false);
  await d.click(d.button("Cancel"));
  expect(d.q("plugin-uninstall-confirm")).toBeNull();
  expect(d.calls.some((c) => c.type === "plugins.uninstall")).toBe(false);
  await d.click(d.button("Uninstall global-one"));
  await d.click(d.q("plugin-uninstall-confirm")!.querySelector("button:not([aria-label])") as HTMLElement);
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "opencode", pluginId: "global-one", scope: "user" });
  // A project plugin is removed without asking.
  await d.click(d.button("Uninstall mine"));
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "opencode", pluginId: "mine", scope: "project" });
  expect(global).toBeDefined();
});

