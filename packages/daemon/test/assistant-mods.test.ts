// @module-tag user-visible
// The Assistant's mods, MCP and skills tools (docs/spec.md "Assistant: mods"): list shapes, the handler message each change maps to, user scope only.
import { describe, expect, it, vi } from "vitest";
import { ConfigError } from "../src/config.ts";
import { ToolError, type DaemonToolCtx } from "../src/daemon-mcp.ts";
import type { AssistantDeps } from "../src/assistant/deps.ts";
import { modsTools } from "../src/assistant/mods.ts";

const DIR = "/cfg/assistant";
const ctx = { sessionId: "me", cwd: DIR } as DaemonToolCtx;

function setup(o: { noAddons?: boolean; mcpServers?: unknown[] } = {}) {
  const addons = vi.fn(async (m: { type: string; name?: string }) => {
    if (m.type === "addons.list") return { addons: [{ name: "gojo", source: { kind: "git", url: "https://example.com/g.git" }, state: "needs_approval", approved: [], manifest: { version: "1.0.0", description: "Theme", capabilities: ["ui.pane"], themes: [{ id: "dark" }] } }], picks: {} };
    if (m.type === "addons.checkUpdate") return { name: m.name, current: "a", latest: "b", added: ["ui.toast"], removed: [] };
    return { name: m.name ?? "x", source: { kind: "local", path: "/p" }, state: "enabled", approved: [] };
  });
  const plugins = vi.fn(async (m: { type: string }) =>
    m.type === "plugins.list"
      ? {
          installed: [
            { id: "a@m", scope: "user", enabled: true, updatable: false, version: "1" },
            { id: "p@m", scope: "project", enabled: true, updatable: false },
          ],
          available: [{ pluginId: "b@m", marketplaceName: "m", description: "B" }],
          marketplaces: [{ name: "m", source: "github:x/y" }],
        }
      : { reload: { reloaded: 1, failed: [], errorCount: 0 } },
  );
  const mcp = vi.fn(async (m: { type: string }) => (m.type === "mcp.list" ? { servers: o.mcpServers ?? [{ name: "s1", status: "connected", scope: "user", config: { type: "stdio", command: "npx" }, tools: [{ name: "t" }] }] } : {}));
  const skills = vi.fn(async (m: { type: string; name?: string; state?: string }) => ({ skills: [{ name: "pdf", description: "d", source: "user", state: m.state ?? "on" }], confirmed: true }));
  const deps = { assistantDir: DIR, sessions: new Map(), addons: o.noAddons ? undefined : { handle: addons }, plugins: { handle: plugins }, config: { mcp, skills } } as unknown as AssistantDeps;
  const tools = modsTools(deps, {} as never);
  const call = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run(ctx, args) as Promise<any>;
  return { call, addons, plugins, mcp, skills, tools };
}

describe("mods_list", () => {
  it("lists addons and the user's plugins with what can be installed", async () => {
    const { call, plugins } = setup();
    const r = await call("mods_list");
    expect(r.addons).toMatchObject([{ name: "gojo", state: "needs_approval", version: "1.0.0", themes: ["dark"], note: expect.stringContaining("approval") }]);
    expect(r.plugins).toEqual([{ id: "a@m", version: "1", enabled: true, updatable: false }]);
    expect(r.available).toEqual([{ id: "b@m", marketplace: "m", description: "B" }]);
    expect(plugins).toHaveBeenCalledWith(expect.objectContaining({ type: "plugins.list", cwd: DIR }), DIR);
    expect(Object.keys(await call("mods_list", { kind: "plugin" }))).not.toContain("addons");
  });
});

describe("mods_change", () => {
  it("maps each action to the handler message of the Settings dialogs, user scope", async () => {
    const { call, addons, plugins } = setup();
    await call("mods_change", { kind: "plugin", action: "install", id: "b@m" });
    await call("mods_change", { kind: "plugin", action: "uninstall", id: "b@m" });
    await call("mods_change", { kind: "plugin", action: "disable", id: "b@m" });
    await call("mods_change", { kind: "plugin", action: "update", id: "b@m" });
    expect(plugins.mock.calls.map(([m]) => m)).toMatchObject([
      { type: "plugins.install", pluginId: "b@m", scope: "user", cwd: DIR },
      { type: "plugins.uninstall", pluginId: "b@m", scope: "user" },
      { type: "plugins.setEnabled", pluginId: "b@m", enabled: false },
      { type: "plugins.update", pluginId: "b@m", scope: "user" },
    ]);
    await call("mods_change", { kind: "addon", action: "install", source: { kind: "local", path: "/p" } });
    await call("mods_change", { kind: "addon", action: "enable", id: "gojo" });
    const up = await call("mods_change", { kind: "addon", action: "update", id: "gojo" });
    expect(addons.mock.calls.map(([m]) => m)).toMatchObject([{ type: "addons.install", source: { kind: "local", path: "/p" } }, { type: "addons.setEnabled", name: "gojo", enabled: true }, { type: "addons.checkUpdate", name: "gojo" }, { type: "addons.update", name: "gojo", sha: "b" }]);
    expect(up.capabilitiesAdded).toEqual(["ui.toast"]);
  });
  it("asks for what the action needs and turns a handler error into a tool error", async () => {
    const { call, plugins } = setup();
    await expect(call("mods_change", { kind: "addon", action: "install" })).rejects.toThrow(ToolError);
    await expect(call("mods_change", { kind: "plugin", action: "install" })).rejects.toThrow("needs `id`");
    plugins.mockRejectedValueOnce(new ConfigError("cli_failed", "already installed"));
    await expect(call("mods_change", { kind: "plugin", action: "install", id: "a@m" })).rejects.toThrow("cli_failed: already installed");
  });
});

describe("mcp_list / mcp_change", () => {
  it("lists user servers without env or headers; a project scope is refused", async () => {
    const { call, mcp } = setup();
    expect(await call("mcp_list")).toEqual({ servers: [{ name: "s1", status: "connected", scope: "user", type: "stdio", command: "npx", tools: 1 }] });
    await expect(call("mcp_list", { scope: "project" })).rejects.toThrow("Only the user scope");
    await expect(call("mcp_change", { action: "remove", name: "s1", scope: "local" })).rejects.toThrow("Only the user scope");
    expect(mcp.mock.calls.every(([m]) => m.type === "mcp.list")).toBe(true);
  });
  it("maps add, remove, enable and reconnect to the dialog's messages with scope user", async () => {
    const { call, mcp } = setup();
    await call("mcp_change", { action: "add", name: "s2", config: { transport: "http", url: "https://example.com/mcp", headers: [] } });
    await call("mcp_change", { action: "remove", name: "s2" });
    await call("mcp_change", { action: "disable", name: "s1" });
    await call("mcp_change", { action: "reconnect", name: "s1" });
    const sent = mcp.mock.calls.map(([m]) => m).filter((m) => m.type !== "mcp.list");
    expect(sent).toMatchObject([
      { type: "mcp.add", name: "s2", scope: "user", cwd: DIR, config: { transport: "http" } },
      { type: "mcp.remove", name: "s2", scope: "user" },
      { type: "mcp.toggle", name: "s1", enabled: false },
      { type: "mcp.reconnect", name: "s1" },
    ]);
    await expect(call("mcp_change", { action: "add", name: "s3" })).rejects.toThrow("needs `config`");
  });
});

describe("skills_list / skills_change", () => {
  it("lists skills and sets a state through skills.setState", async () => {
    const { call, skills } = setup();
    expect(await call("skills_list")).toEqual({ skills: [{ name: "pdf", source: "user", state: "on", description: "d" }] });
    expect(await call("skills_change", { name: "pdf", state: "off" })).toEqual({ name: "pdf", state: "off", confirmed: true });
    expect(skills).toHaveBeenLastCalledWith(expect.objectContaining({ type: "skills.setState", name: "pdf", state: "off", cwd: DIR }), DIR, undefined);
  });
});

describe("without a Hub", () => {
  it("addon changes explain that addons live on the Hub; plugins still work", async () => {
    const { call } = setup({ noAddons: true });
    await expect(call("mods_change", { kind: "addon", action: "enable", id: "x" })).rejects.toThrow("Hub");
    expect((await call("mods_list")).addons).toEqual([]);
  });
});
