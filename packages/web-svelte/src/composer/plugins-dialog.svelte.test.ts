// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { ConfigCapabilities, PluginsListResult } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import PluginsDialog from "./plugins-dialog.svelte";
import { all, click, q, settle, type as typeIn } from "./dialog-test-utils.ts";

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

let app: ReturnType<typeof mount> | undefined;
const unmountApp = () => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
};
afterEach(unmountApp);

const nows = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
const trim = (s: string | null | undefined) => (s ?? "").trim();

type Handler = (msg: Request) => unknown;
async function render(handlers: Record<string, Handler> = {}, props: { reloadFailed?: boolean; sessionId?: string; engine?: "opencode" | "codex"; config?: ConfigCapabilities; onNotice?: (text: string) => void } = { sessionId: "s1" }) {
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
  const state = $state({ open: true });
  app = mount(PluginsDialog, {
    target: document.body,
    props: {
      cwd: "/p",
      engine: props.engine,
      config: props.config,
      sessionId: props.sessionId,
      reloadFailed: props.reloadFailed,
      request: request as never,
      onRestarted,
      onNotice: props.onNotice,
      get open() {
        return state.open;
      },
      onClose: () => (onClose(), (state.open = false)),
    },
  });
  await settle();
  const text = () => q("plugins-dialog")?.textContent ?? "";
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => trim(b.textContent) === label || b.getAttribute("aria-label") === label);
  return { calls, text, button, onClose, onRestarted, close: () => void (state.open = false) };
}

it("shows tabs with counts and installed rows with dot, id, description, MCP chips, switch and the actions the rule allows", async () => {
  await render();
  expect(nows(q("plugins-tab-plugins")!.textContent)).toBe("Plugins2");
  expect(nows(q("plugins-tab-marketplaces")!.textContent)).toBe("Marketplaces2");
  const [pony, notes] = all("plugin-installed");
  expect(pony!.textContent).toContain("ponytail@ponytail");
  expect(pony!.textContent).toContain("Lazy senior dev");
  expect(all("plugin-mcp").map((c) => c.title)).toEqual(["lazy: connected", "docs: failed - boom"]);
  expect(all("plugin-switch").map((s) => [s.getAttribute("aria-label"), s.getAttribute("aria-checked"), s.title])).toEqual([
    ["Enable ponytail@ponytail", "true", "Turn off (stays installed, does not load)"],
    ["Enable notes@synced", "false", "Enable plugin"],
  ]);
  // Update only for the user-scope marketplace plugin, not for the synced one.
  expect(pony!.querySelector('[aria-label="Update plugin"]')?.getAttribute("title")).toBe("Update to the newest version");
  expect(notes!.querySelector('[aria-label="Update plugin"]')).toBeNull();
  expect(notes!.querySelector('[aria-label="Uninstall notes@synced"]')?.getAttribute("title")).toBe("Uninstall");
});

it("toggles and uninstalls, then refreshes the list", async () => {
  const d = await render();
  await click(all("plugin-switch")[0]);
  expect(d.calls).toContainEqual({ type: "plugins.setEnabled", cwd: "/p", pluginId: "ponytail@ponytail", enabled: false });
  const lists = d.calls.filter((c) => c.type === "plugins.list").length;
  await click(d.button("Uninstall notes@synced"));
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", pluginId: "notes@synced", scope: "synced" });
  expect(d.calls.filter((c) => c.type === "plugins.list").length).toBe(lists + 1);
});

/** A daemon that holds each setEnabled reply until the test answers it; the list shows the saved values. */
function held() {
  const enabled = new Map(LIST.installed.map((p) => [p.id, p.enabled]));
  const saves: { id: string; enabled: boolean; ok: () => Promise<void>; fail: (message: string) => Promise<void> }[] = [];
  const handlers: Record<string, Handler> = {
    "plugins.list": () => ({ ...structuredClone(LIST), installed: LIST.installed.map((p) => ({ ...p, enabled: enabled.get(p.id)! })) }),
    "plugins.setEnabled": (m) => {
      const { pluginId, enabled: on } = m as { pluginId: string; enabled: boolean };
      return new Promise((resolve, reject) =>
        saves.push({
          id: pluginId,
          enabled: on,
          ok: async () => (enabled.set(pluginId, on), resolve(OK), await settle()),
          fail: async (message) => (reject(new Error(message)), await settle()),
        }),
      );
    },
  };
  return { saves, handlers, sent: () => saves.map((s) => s.enabled) };
}
const checked = () => all("plugin-switch").map((s) => s.getAttribute("aria-checked"));

it("the switch changes at the click and other rows stay usable; an older list answer does not move it back", async () => {
  const h = held();
  const d = await render(h.handlers);
  await click(all("plugin-switch")[0]);
  const sw = all("plugin-switch")[0]!;
  expect(checked()).toEqual(["false", "false"]);
  expect(sw.getAttribute("aria-disabled")).not.toBe("true");
  expect(sw.getAttribute("aria-label")).toBe("Enable ponytail@ponytail");
  await click(all("plugin-switch")[1]);
  expect(checked()).toEqual(["false", "true"]);
  // The second row's save ends first: its list read still has the first row's old value.
  const lists = d.calls.filter((c) => c.type === "plugins.list").length;
  await h.saves[1]!.ok();
  expect(d.calls.filter((c) => c.type === "plugins.list").length).toBeGreaterThan(lists);
  expect(checked()).toEqual(["false", "true"]);
  await h.saves[0]!.ok();
  expect(checked()).toEqual(["false", "true"]);
});

it("clicks during a save keep the last value: off-on-off sends one request, off-on sends two in order", async () => {
  const h = held();
  await render(h.handlers);
  for (let i = 0; i < 3; i++) await click(all("plugin-switch")[0]);
  await h.saves[0]!.ok();
  expect(h.sent()).toEqual([false]);
  for (let i = 0; i < 2; i++) await click(all("plugin-switch")[0]);
  expect(h.sent()).toEqual([false, true]);
  await h.saves[1]!.ok();
  expect(h.sent()).toEqual([false, true, false]);
  expect(checked()[0]).toBe("false");
});

it("a failed save puts the switch back with the reason under its row", async () => {
  const h = held();
  await render(h.handlers);
  await click(all("plugin-switch")[0]);
  await h.saves[0]!.fail("settings.json is not valid JSON");
  expect(checked()).toEqual(["true", "false"]);
  const [pony, notes] = all("plugin-installed");
  expect(trim(pony!.querySelector('[data-testid="switch-note"]')?.textContent)).toBe("ponytail@ponytail was not changed: settings.json is not valid JSON");
  expect(notes!.querySelector('[data-testid="switch-note"]')).toBeNull();
});

it("a dialog closed during a save still sends the last value, and a failure is told as a notice", async () => {
  const h = held();
  const onNotice = vi.fn();
  const d = await render(h.handlers, { sessionId: "s1", onNotice });
  await click(all("plugin-switch")[0]);
  await click(all("plugin-switch")[0]);
  d.close();
  await settle();
  await h.saves[0]!.ok();
  expect(h.sent()).toEqual([false, true]);
  await h.saves[1]!.fail("boom");
  expect(onNotice).toHaveBeenCalledExactlyOnceWith("ponytail@ponytail was not changed: boom");
});

it("Uninstall is disabled with a pending label while its request runs; a double click sends one request", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const d = await render({ "plugins.uninstall": async () => (await gate, OK) });
  const un = d.button("Uninstall notes@synced")!;
  un.click();
  un.click();
  await settle();
  expect(d.calls.filter((c) => c.type === "plugins.uninstall")).toHaveLength(1);
  expect(un.disabled).toBe(true);
  expect(un.getAttribute("aria-label")).toBe("Uninstalling…");
  release();
  await settle();
});

it("lists available plugins by installs with source and official badge, filters by search, installs through the scope picker", async () => {
  const d = await render();
  const rows = all("plugin-available");
  expect(rows.map((r) => trim(r.querySelector("span")!.textContent))).toEqual(["big", "small"]);
  expect(rows[0]!.textContent).toContain("1.2k installs");
  expect(rows[0]!.textContent).toContain("from claude-plugins-official");
  expect(rows[0]!.querySelector('[title="Official Claude Code marketplace"]')).not.toBeNull();
  expect(rows[0]!.querySelector("a")!.href).toBe("https://github.com/anthropics/claude-plugins-official/tree/main/plugins/big");
  expect(rows[1]!.querySelector('[title="Official Claude Code marketplace"]')).toBeNull();
  expect(rows[0]!.querySelector(".text-faint")).toBeNull();
  await typeIn(q("plugins-search")!, "git");
  expect(all("plugin-available").length).toBe(1);
  await click(all("plugin-available")[0]!.querySelector("button"));
  const picker = q("plugin-scopes")!;
  expect(picker.textContent).toContain("Install, update and use only plugins you trust.");
  expect([...picker.querySelectorAll("button")].map((b) => nows(b.textContent))).toEqual(
    ["Install for youYou, in every project", "Install for this projectEveryone on this project", "Install locallyOnly you, only this project", "Cancel"].map(nows),
  );
  await click([...picker.querySelectorAll("button")][2]);
  expect(d.calls).toContainEqual({ type: "plugins.install", cwd: "/p", pluginId: "big@claude-plugins-official", scope: "local" });
});

it("shows progress while a plugin installs (a git clone can take minutes) and blocks a second install", async () => {
  let finish!: (v: unknown) => void;
  await render({ "plugins.install": () => new Promise((r) => (finish = r)) });
  await click(all("plugin-available")[0]!.querySelector("button"));
  await click([...q("plugin-scopes")!.querySelectorAll("button")][0]);
  expect(trim(q("plugins-installing")!.textContent)).toBe("Installing big@claude-plugins-official…");
  expect(all("plugin-available").flatMap((r) => [...r.querySelectorAll("button")]).every((b) => b.disabled)).toBe(true);
  finish(OK);
  await settle();
  expect(q("plugins-installing")).toBeNull();
});

it("shows the install error line", async () => {
  await render({
    "plugins.install": () => {
      throw new Error('Plugin "big" is already installed.');
    },
  });
  await click(all("plugin-available")[0]!.querySelector("button"));
  await click([...q("plugin-scopes")!.querySelectorAll("button")][0]);
  expect(trim(q("banner-error")!.textContent)).toBe('Plugin "big" is already installed.');
});

it("updates: a notice when nothing changed, a dialog per failure kind with its actions", async () => {
  let next: unknown = { outcome: "ok", message: "ponytail is already at the latest version (4.9.0)." };
  const d = await render({ "plugins.update": () => next });
  await click(d.button("Update plugin"));
  expect(d.calls).toContainEqual({ type: "plugins.update", cwd: "/p", pluginId: "ponytail@ponytail", scope: "user" });
  expect(trim(q("banner-success")!.textContent)).toBe("ponytail is up to date.");
  next = { outcome: "failed", kind: "not_found", message: 'Plugin "ponytail" not found' };
  await click(d.button("Update plugin"));
  expect(q("plugins-update-failure")!.textContent).toContain("ponytail (local copy) has no ponytail");
  next = { outcome: "ok", reload: OK.reload };
  await click(d.button("Update marketplace and retry"));
  expect(d.calls).toContainEqual({ type: "marketplace.update", cwd: "/p", name: "ponytail" });
  expect(d.calls.filter((c) => c.type === "plugins.update").length).toBe(3);
  expect(q("plugins-update-failure")).toBeNull();
  next = { outcome: "failed", kind: "policy", message: "blocked" };
  await click(d.button("Update plugin"));
  expect(nows(q("plugins-update-failure")!.textContent)).toBe(nows("Updating ponytail is not allowedA policy from your organization prevents this update.OK"));
  await click(d.button("OK"));
  // "Turned off" for a plugin that is on reads as the generic failure.
  next = { outcome: "failed", kind: "disabled", message: "x" };
  await click(d.button("Update plugin"));
  expect(q("plugins-update-failure")!.textContent).toContain("Could not update ponytail");
  expect(d.button("Copy error")).toBeDefined();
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

it("with OpenCode the Update of an outdated plugin is sent with the engine", async () => {
  const list: PluginsListResult = { installed: [{ id: "old-pkg", scope: "project", enabled: true, updatable: true }], available: [], marketplaces: [] };
  const d = await render({ "plugins.list": () => structuredClone(list), "plugins.update": () => ({ outcome: "ok", message: "updated" }) }, { engine: "opencode", config: OPENCODE, sessionId: "s1" });
  await click(d.button("Update plugin"));
  expect(d.calls).toContainEqual({ type: "plugins.update", cwd: "/p", engine: "opencode", pluginId: "old-pkg", scope: "project" });
});

it("shows the reload-failed dialog after a change, and Restart restarts those sessions", async () => {
  const d = await render({ "plugins.setEnabled": () => ({ reload: { reloaded: 0, failed: ["s1"], errorCount: 0 } }) });
  await click(all("plugin-switch")[1]);
  expect(nows(q("plugins-reload-failed")!.textContent)).toBe(nows("Reload pluginsReloading plugins failed in this session.Try againRestartCancel"));
  await click(d.button("Restart"));
  expect(d.calls).toContainEqual({ type: "plugins.restart", cwd: "/p", sessionId: "s1" });
  expect(d.onRestarted).toHaveBeenCalledWith(["s1"]);
  expect(d.onClose).toHaveBeenCalled();
});

it("Restart goes on after a session that refuses and shows its error", async () => {
  const d = await render({
    "plugins.setEnabled": () => ({ reload: { reloaded: 0, failed: ["s1", "s2"], errorCount: 0 } }),
    "plugins.restart": (m) => {
      if ((m as { sessionId: string }).sessionId === "s1") throw new Error("Background work still runs");
      return {};
    },
  });
  await click(all("plugin-switch")[1]);
  await click(d.button("Restart"));
  expect(d.calls.filter((c) => c.type === "plugins.restart")).toHaveLength(2);
  expect(d.onRestarted).toHaveBeenCalledWith(["s2"]);
  expect(d.text()).toContain("Background work still runs");
  expect(d.onClose).not.toHaveBeenCalled();
});

it("shows the restart banner for a session whose reload failed", async () => {
  const d = await render({}, { sessionId: "s1", reloadFailed: true });
  expect(nows(q("plugins-restart-banner")!.textContent)).toBe(nows("Plugin changes apply after Claude restartsRestart"));
  await click(q("plugins-restart-banner")!.querySelector("button"));
  expect(d.calls).toContainEqual({ type: "plugins.restart", cwd: "/p", sessionId: "s1" });
});

it("explains loading and empty states", async () => {
  let resolve!: (v: unknown) => void;
  const d = await render({ "plugins.list": () => new Promise((r) => (resolve = r)) });
  expect(d.text()).toContain("Loading plugins…");
  await click(q("plugins-tab-marketplaces"));
  expect(d.text()).toContain("Loading marketplaces…");
  resolve({ installed: [], available: [], marketplaces: [] });
  await settle();
  expect(d.text()).toContain("No marketplaces yet. Add one above.");
  await click(q("plugins-tab-plugins"));
  expect(d.text()).toContain("No plugins yet. Add a marketplace to find some.");
});

it("explains the load failure on both tabs", async () => {
  const e = await render({
    "plugins.list": () => {
      throw new Error("Claude CLI timed out after 30s");
    },
  });
  expect(e.text()).toContain("Failed to load plugins: Claude CLI timed out after 30s");
  await click(q("plugins-tab-marketplaces"));
  expect(e.text()).toContain("Failed to load marketplaces: Claude CLI timed out after 30s");
});

it("manages marketplaces: source text, add with Enter and its error, refresh, remove after the inline confirm", async () => {
  let fail = true;
  const d = await render({
    "marketplace.add": () => {
      if (fail) throw new Error("Path does not exist: /x");
      return {};
    },
  });
  await click(q("plugins-tab-marketplaces"));
  const rows = all("marketplace-row");
  expect(rows.map((r) => nows(r.textContent))).toEqual(["claude-plugins-officialGitHub: anthropics/claude-plugins-official", "localDirectory: /home/me/mk"].map(nows));
  expect(rows[0]!.querySelector("a")!.href).toBe("https://github.com/anthropics/claude-plugins-official");
  expect(rows[1]!.querySelector("a")).toBeNull();
  const input = q("marketplace-source")! as HTMLInputElement;
  expect(input.placeholder).toBe("GitHub repo, URL, or path…");
  await typeIn(input, "/x");
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settle();
  expect(d.calls).toContainEqual({ type: "marketplace.add", cwd: "/p", source: "/x" });
  expect(trim(q("banner-error")!.textContent)).toBe("Failed to add marketplace: Path does not exist: /x");
  // The error belongs to the tab it came from.
  await click(q("plugins-tab-plugins"));
  expect(q("banner-error")).toBeNull();
  await click(q("plugins-tab-marketplaces"));
  fail = false;
  await click(d.button("Add"));
  expect((q("marketplace-source") as HTMLInputElement).value).toBe("");
  await click(all("marketplace-row")[1]!.querySelector('[aria-label="Refresh marketplace"]'));
  expect(d.calls).toContainEqual({ type: "marketplace.update", cwd: "/p", name: "local" });
  await click(all("marketplace-row")[1]!.querySelector('[aria-label="Remove marketplace"]'));
  expect(nows(q("marketplace-remove-confirm")!.textContent)).toBe(nows("Remove local? Its plugins are uninstalled.RemoveCancel"));
  expect(d.calls.some((c) => c.type === "marketplace.remove")).toBe(false);
  await click(d.button("Remove"));
  expect(d.calls).toContainEqual({ type: "marketplace.remove", cwd: "/p", name: "local" });
});

const OC_LIST: PluginsListResult = {
  installed: [
    { id: "mine", scope: "project", enabled: true, updatable: false },
    { id: "global-one", scope: "user", enabled: true, updatable: false },
    { id: "file:///p/.opencode/plugins/auto.js", scope: "folder", enabled: true, updatable: false },
  ],
  available: [],
  marketplaces: [],
};

it("with OpenCode flags that write the user scope a global plugin has Uninstall, which asks first and removes it only after Uninstall in the confirm", async () => {
  const caps: ConfigCapabilities = { ...OPENCODE, pluginRemoveScopes: ["project", "user"] };
  const d = await render({ "plugins.list": () => structuredClone(OC_LIST) }, { engine: "opencode", config: caps, sessionId: "s1" });
  const [, , folder] = all("plugin-installed");
  expect(folder!.querySelector("button")).toBeNull();
  await click(d.button("Uninstall global-one"));
  const confirm = q("plugin-uninstall-confirm")!;
  expect(confirm.textContent).toContain("Uninstall global-one?");
  expect(confirm.textContent).toContain("Removes it from ~/.config/opencode/opencode.json. Every project loses it.");
  expect(d.calls.some((c) => c.type === "plugins.uninstall")).toBe(false);
  await click([...confirm.querySelectorAll("button")].find((b) => trim(b.textContent) === "Cancel"));
  expect(q("plugin-uninstall-confirm")).toBeNull();
  expect(d.calls.some((c) => c.type === "plugins.uninstall")).toBe(false);
  await click(d.button("Uninstall global-one"));
  await click(q("plugin-uninstall-confirm")!.querySelector("button:not([aria-label])"));
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "opencode", pluginId: "global-one", scope: "user" });
  // A project plugin is removed without asking.
  await click(d.button("Uninstall mine"));
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "opencode", pluginId: "mine", scope: "project" });
});

it("with OpenCode flags the dialog has no marketplaces tab, no switch, and an install box; only a project plugin has Uninstall", async () => {
  let applied = false;
  let fails = false;
  const d = await render(
    { "plugins.list": () => structuredClone(OC_LIST), "plugins.install": () => (fails ? Promise.reject(new Error("is already in the plugin list")) : applied ? { reload: { reloaded: 0, failed: [], errorCount: 0 }, applied: false } : OK) },
    { engine: "opencode", config: OPENCODE, sessionId: "s1" },
  );
  expect(d.calls.find((c) => c.type === "plugins.list")).toEqual({ type: "plugins.list", cwd: "/p", engine: "opencode" });
  // The chips of Claude plugins are not asked for: OpenCode has none.
  expect(d.calls.some((c) => c.type === "mcp.list")).toBe(false);
  expect(q("plugins-tab-marketplaces")).toBeNull();
  expect(all("plugin-switch")).toHaveLength(0);
  expect(all("plugin-dot")).toHaveLength(0);
  expect(q("plugins-search")).toBeNull();
  expect(q("plugins-gaps")!.textContent).toContain(OPENCODE.gaps.pluginSwitch);
  expect(q("plugins-gaps")!.textContent).toContain(OPENCODE.gaps.marketplaces);
  const [mine, global, folder] = all("plugin-installed");
  expect(mine!.querySelector('[aria-label="Uninstall mine"]')).not.toBeNull();
  expect(global!.querySelector('[aria-label="Uninstall global-one"]')).toBeNull();
  expect(folder!.querySelector("button")).toBeNull();
  expect(global!.textContent).toContain(OPENCODE.gaps.pluginRemoveScope);
  await click(d.button("Uninstall mine"));
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "opencode", pluginId: "mine", scope: "project" });
  const input = q("plugins-spec") as HTMLInputElement;
  await typeIn(input, "file:///p/listed.js");
  applied = true;
  await click(d.button("Add plugin"));
  expect(d.calls).toContainEqual({ type: "plugins.install", cwd: "/p", engine: "opencode", pluginId: "file:///p/listed.js", scope: "project" });
  expect(trim(q("banner-success")!.textContent)).toBe("Saved. It applies when the sessions of this folder are idle.");
  expect(input.value).toBe("");
  // A refused entry stays typed.
  await typeIn(input, "dup");
  fails = true;
  await click(d.button("Add plugin"));
  expect(q("banner-error")).not.toBeNull();
  expect(input.value).toBe("dup");
});

it("two saves whose replies are lost: the note goes once a list shows the change", async () => {
  const h = held();
  const list = h.handlers["plugins.list"]!;
  const lists: (() => void)[] = [];
  let hold = false;
  await render({ ...h.handlers, "plugins.list": (m) => (hold ? new Promise((r) => lists.push(() => r(list(m)))) : list(m)) });
  await click(all("plugin-switch")[0]);
  await click(all("plugin-switch")[1]);
  hold = true;
  // Saved on disk, reply lost: the list shows the wanted values afterwards.
  await h.saves[0]!.fail("Connection lost");
  await h.saves[1]!.fail("Connection lost");
  h.saves[0]!.ok(); h.saves[1]!.ok();
  for (const l of lists) { l(); await settle(); }
  expect(checked()).toEqual(["false", "true"]);
  expect(all("switch-note").map((n) => trim(n.textContent))).toEqual([]);
});

it("one plugin in two scopes: one save at a time, because the request names no scope", async () => {
  const h = held();
  const list = h.handlers["plugins.list"]!;
  await render({ ...h.handlers, "plugins.list": (m) => { const l = list(m) as any; return { ...l, installed: [l.installed[0], { ...l.installed[0], scope: "local" }] }; } });
  await click(all("plugin-switch")[0]);
  await click(all("plugin-switch")[1]);
  expect(h.saves.length).toBe(1);
  const other = all("plugin-installed")[1]!;
  for (const label of ["Update plugin", "Uninstall ponytail@ponytail"]) expect(other.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.disabled).toBe(true);
});

// The app builds one props object for the lazy dialog: a `config.changed` replaces every prop at once, with the same values.
it("a config change keeps the open dialog: no reload from scratch, the note and the focus stay", async () => {
  let bag = $state.raw({ changed: 0 });
  const request = vi.fn(async (msg: Request) => {
    if (msg.type === "plugins.list") return structuredClone(LIST);
    if (msg.type === "mcp.list") return { servers: [] };
    if (msg.type === "plugins.setEnabled") throw new Error("boom");
    return {};
  });
  app = mount(PluginsDialog, {
    target: document.body,
    props: { onRestarted: vi.fn(), request: request as never, onClose: vi.fn(), get open() { return !!bag; }, get cwd() { return bag && "/p"; }, get sessionId() { return bag && "s1"; }, get changed() { return bag.changed; } },
  });
  await settle();
  all("plugin-switch")[0]!.focus();
  await click(all("plugin-switch")[0]);
  expect(q("switch-note")!.textContent).toContain("boom");
  const focused = document.activeElement;
  bag = { changed: 1 };
  flushSync();
  expect(all("plugin-installed").length).toBeGreaterThan(0);
  await settle();
  expect(q("switch-note")!.textContent).toContain("boom");
  expect(document.activeElement).toBe(focused);
});

const CODEX: ConfigCapabilities = {
  mcpScopes: ["user"],
  pluginRemoveScopes: ["user"],
  mcpTransports: ["stdio", "http"],
  skillStates: ["on", "off"],
  pluginListUpdates: "Codex reads its marketplaces again.",
  gaps: { pluginUpdate: "Codex updates a plugin together with its marketplace." },
};
const CX_LIST: PluginsListResult = {
  installed: [{ id: "left@gone", scope: "user", enabled: true, description: "No marketplace", updatable: false }],
  available: [
    { pluginId: "far@acme", name: "far", marketplaceName: "acme", official: false, installCount: 0, sourceUrl: "https://git.example.com/far.git", source: "sub, v1", marketplaceSource: "https://git.example.com/acme.git", handle: "h1" },
    { pluginId: "trap@acme", name: "trap", marketplaceName: "acme", official: false, installCount: 0, source: "javascript:alert(1)", marketplaceSource: "/p/marketplace.json", handle: "h2" },
  ],
  marketplaces: [
    { name: "acme", source: "git", url: "https://git.example.com/acme.git", official: false },
    { name: "acme", source: "file", path: "/p/marketplace.json", official: false, removeGap: "Codex found it", updatable: false },
  ],
  errors: [{ path: "/p/broken.json", message: "invalid <b>file</b>" }],
};
const codex = (handlers: Record<string, Handler> = {}) =>
  render({ "plugins.list": (m) => ({ ...structuredClone(CX_LIST), ...(!(m as { available?: boolean }).available && { available: [] }) }), ...handlers }, { engine: "codex", config: CODEX, sessionId: "s1" });

it("with Codex flags the list of what can be installed comes only after a click, and an install shows source and marketplace first", async () => {
  const d = await codex({ "plugins.install": () => ({ ...OK, notice: "Installed. Some apps need a sign-in." }) });
  expect(d.calls).toEqual([{ type: "plugins.list", cwd: "/p", engine: "codex" }]);
  expect(all("plugin-available")).toHaveLength(0);
  expect(d.text()).toContain("Codex reads its marketplaces again.");
  expect(q("plugins-spec")).toBeNull();
  expect(q("plugins-errors")!.textContent).toBe("/p/broken.json: invalid <b>file</b>");
  await click(q("plugins-browse"));
  expect(d.calls.at(-1)).toEqual({ type: "plugins.list", cwd: "/p", engine: "codex", available: true });
  const [far, trap] = all("plugin-available");
  expect(nows(far!.textContent)).toContain("fromacme(https://git.example.com/acme.git)Source:https://git.example.com/far.gitsub,v1");
  expect(nows(trap!.textContent)).toContain("fromacme(/p/marketplace.json)Source:javascript:alert(1)");
  expect(trap!.querySelector("a")).toBeNull();
  await click(far!.querySelector("button"));
  const scopes = q("plugin-scopes")!;
  expect(scopes.textContent).not.toContain("Anthropic");
  expect(scopes.textContent).toContain("programs that run");
  expect([...scopes.querySelectorAll("button")].map((b) => nows(b.textContent))).toEqual(["InstallforyouYou,ineveryproject", "Cancel"]);
  expect(d.calls.some((c) => c.type === "plugins.install")).toBe(false);
  await click(scopes.querySelector("button"));
  expect(d.calls).toContainEqual({ type: "plugins.install", cwd: "/p", engine: "codex", pluginId: "far@acme", scope: "user", handle: "h1" });
  expect(trim(q("banner-success")!.textContent)).toBe("Installed. Some apps need a sign-in.");
  // No file of another Engine is named, and Codex can install it again: no question.
  await click(d.button("Uninstall left@gone"));
  expect(q("plugin-uninstall-confirm")).toBeNull();
  expect(d.calls).toContainEqual({ type: "plugins.uninstall", cwd: "/p", engine: "codex", pluginId: "left@gone", scope: "user" });
});

it("with Codex flags a marketplace says that its update changes the plugins; one that Codex found itself has no buttons", async () => {
  const d = await codex({ "marketplace.update": () => ({ notice: "acme is up to date." }) });
  await click(q("plugins-tab-marketplaces"));
  const [mine, found] = all("marketplace-row");
  expect(found!.querySelector("button")).toBeNull();
  expect(found!.textContent).toContain("Codex found it");
  await click(mine!.querySelector('[aria-label="Update marketplace and its installed plugins"]'));
  expect(d.calls).toContainEqual({ type: "marketplace.update", cwd: "/p", engine: "codex", name: "acme" });
  expect(trim(q("banner-success")!.textContent)).toBe("acme is up to date.");
  await click(mine!.querySelector('[aria-label="Remove marketplace"]'));
  expect(all("marketplace-remove-confirm")).toHaveLength(1);
});

it.each([
  [["a@acme", "b@acme"], "Remove acme? These plugins are uninstalled: a@acme, b@acme."],
  [["a", "b", "c", "d", "e", "f", "g"], "Remove acme? These plugins are uninstalled: a, b, c, d, e and 2 more."],
  [[], "Remove acme? No plugin is uninstalled."],
  [undefined, "Remove acme? Its plugins are uninstalled."],
])("the question before a marketplace is removed names the plugins that go: %j", async (uninstalls, question) => {
  await codex({ "plugins.list": () => ({ installed: [], available: [], marketplaces: [{ name: "acme", source: "git", url: "https://git.example.com/acme.git", official: false, ...(uninstalls && { uninstalls }) }] }) });
  await click(q("plugins-tab-marketplaces"));
  await click(q("marketplace-row")!.querySelector('[aria-label="Remove marketplace"]'));
  expect(trim(q("marketplace-remove-confirm")!.querySelector("span")!.textContent)).toBe(question);
});

it("with Codex flags a refused install brings its reason into view", async () => {
  const inView = vi.fn(function (this: HTMLElement) { return trim(this.textContent); });
  HTMLElement.prototype.scrollIntoView = inView as never;
  await codex({ "plugins.install": () => Promise.reject(new Error("fatal: no such host")) });
  await click(q("plugins-browse"));
  await click(all("plugin-available")[0]!.querySelector("button"));
  await click(q("plugin-scopes")!.querySelector("button"));
  expect(inView.mock.results.at(-1)!.value).toBe("fatal: no such host");
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
});

it("with Codex flags a very long list is cut and names the search, which finds the rest", async () => {
  const many = Array.from({ length: 450 }, (_, i) => ({ pluginId: `p${i}@acme`, name: `p${i}`, marketplaceName: "acme", official: false, installCount: 0, source: "x", handle: "h" }));
  const d = await codex({ "plugins.list": () => ({ ...structuredClone(CX_LIST), available: many }) });
  await click(q("plugins-browse"));
  expect(all("plugin-available")).toHaveLength(200);
  expect(trim(q("plugins-more")!.textContent)).toBe("The first 200 of 450 are shown. Search to find the others.");
  await typeIn(q("plugins-search")!, "p449");
  expect(all("plugin-available").map((r) => r.textContent)).toEqual([expect.stringContaining("p449")]);
  expect(q("plugins-more")).toBeNull();
  expect(d.calls.filter((c) => c.type === "plugins.install")).toEqual([]);
});

it("says that the Engine loads no plugins", async () => {
  const d = await codex({ "plugins.list": () => ({ installed: [], available: [], marketplaces: [], off: "Plugins are off in Codex." }) });
  expect(trim(q("banner-warning")!.textContent)).toBe("Plugins are off in Codex.");
  expect(q("plugins-browse")).toBeNull();
  expect(d.button("Add plugin")).toBeUndefined();
});
