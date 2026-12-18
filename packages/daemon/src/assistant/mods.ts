// Assistant tools of slice "mods" (docs/spec.md "Assistant: mods"): list and change the user's mods (addons, plugins), MCP servers and skills.
// User scope only: every request runs with cwd = the Assistant folder and scope "user"; a project scope is refused.
import { z } from "zod";
import type { AddonInfo, AddonSource, McpAddConfig } from "@claude-ui/protocol";
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { ConfigError, type McpRequest, type SkillsRequest } from "../config.ts";
import type { AddonsRequest } from "../addons.ts";
import type { PluginsRequest } from "../plugins.ts";
import { ToolError } from "../daemon-mcp.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

type Bare<T> = T extends unknown ? Omit<T, "reqId"> : never;
const MAX_AVAILABLE = 50;
const KINDS = ["addon", "plugin"] as const;
const ACTIONS = ["install", "uninstall", "enable", "disable", "update"] as const;
const MCP_ACTIONS = ["add", "remove", "enable", "disable", "reconnect"] as const;
const SKILL_STATES = ["on", "name-only", "user-invocable-only", "off"] as const;
const cut = (t: string | undefined, n = 200) => (t === undefined ? undefined : t.length > n ? `${t.slice(0, n)}…` : t);

const userOnly = (scope: string | undefined) => {
  if (scope !== undefined && scope !== "user") throw new ToolError(`Only the user scope can be used here, not "${scope}": project and local scopes belong to a project.`);
};
/** A handler's ConfigError (bad request, CLI failure) as a tool error the agent can read. */
async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ConfigError) throw new ToolError(`${e.code}: ${e.message}`);
    throw e;
  }
}

const mcpConfig = z.discriminatedUnion("transport", [
  z.object({ transport: z.literal("stdio"), command: z.string().min(1), args: z.array(z.string()).default([]), env: z.array(z.string()).default([]).describe("KEY=value") }),
  z.object({ transport: z.enum(["http", "sse"]), url: z.string().min(1), headers: z.array(z.string()).default([]).describe("Header-Name: value") }),
]);
const addonSource = z.union([
  z.object({ kind: z.literal("git"), url: z.string().min(1), ref: z.string().optional(), path: z.string().optional() }),
  z.object({ kind: z.literal("local"), path: z.string().min(1) }),
]);

export const modsTools: AssistantToolSet = (deps) => {
  const cwd = deps.assistantDir;
  const addons = () => {
    if (!deps.addons) throw new ToolError("Mods (addons) are not available on this daemon: they live on the Hub.");
    return deps.addons;
  };
  const live = (sessionId: string) => deps.sessions.get(sessionId)?.claudeQuery();
  const ad = (m: Bare<AddonsRequest>) => (addons().handle as (m: unknown) => Promise<unknown>)({ reqId: "assistant", ...m });
  const pl = (m: Bare<PluginsRequest>) => deps.plugins.handle({ reqId: "assistant", ...m } as PluginsRequest, cwd);
  const mcp = (m: Bare<McpRequest>, q?: Query) => deps.config.mcp({ reqId: "assistant", ...m } as McpRequest, cwd, q);
  const skills = (m: Bare<SkillsRequest>, q?: Query) => deps.config.skills({ reqId: "assistant", ...m } as SkillsRequest, cwd, q);

  const addonRow = (a: AddonInfo) => ({
    name: a.name,
    state: a.state,
    ...(a.manifest && { version: a.manifest.version, description: cut(a.manifest.description), themes: a.manifest.themes.map((t) => t.id), capabilities: a.manifest.capabilities }),
    source: a.source.kind === "git" ? `git ${a.source.url}${a.source.ref ? `#${a.source.ref}` : ""}` : `folder ${a.source.path}`,
    ...(a.state === "needs_approval" && { note: "Needs the user's approval of its capabilities in Settings › Mods." }),
    ...(a.error && { error: cut(a.error) }),
  });
  const mcpRows = async (sessionId: string) => {
    const r = (await mcp({ type: "mcp.list", cwd }, live(sessionId))) as { servers: { name: string; status: string; scope?: string; error?: string; config?: { type: string; command?: string; url?: string }; tools?: unknown[] }[] };
    return r.servers.map((s) => ({ name: s.name, status: s.status, ...(s.scope && { scope: s.scope }), ...(s.config && { type: s.config.type, ...(s.config.command && { command: s.config.command }), ...(s.config.url && { url: s.config.url }) }), tools: s.tools?.length ?? 0, ...(s.error && { error: cut(s.error) }) }));
  };

  const mods_list: AssistantTool = {
    name: "mods_list",
    description: "List the user's mods: addons (mods and themes of this app) and Claude plugins (user scope, plus the marketplace plugins that can be installed).",
    shape: { kind: z.enum(KINDS).optional().describe("Only addons or only plugins") },
    permission: "allow",
    run: async (_ctx, a: { kind?: (typeof KINDS)[number] }) =>
      run(async () => {
        const out: Record<string, unknown> = {};
        if (a.kind !== "plugin") {
          out.addons = deps.addons ? ((await ad({ type: "addons.list" })) as { addons: AddonInfo[] }).addons.map(addonRow) : [];
          if (!deps.addons) out.addonsNote = "Addons live on the Hub.";
        }
        if (a.kind !== "addon") {
          const r = (await pl({ type: "plugins.list", cwd })) as {
            installed: { id: string; version?: string; scope: string; enabled: boolean; description?: string; updatable: boolean }[];
            available: { pluginId: string; description?: string; marketplaceName: string }[];
            marketplaces: { name: string; source: string }[];
          };
          out.plugins = r.installed.filter((p) => p.scope === "user").map((p) => ({ id: p.id, ...(p.version && { version: p.version }), enabled: p.enabled, updatable: p.updatable, ...(p.description && { description: cut(p.description) }) }));
          out.available = r.available.slice(0, MAX_AVAILABLE).map((p) => ({ id: p.pluginId, marketplace: p.marketplaceName, ...(p.description && { description: cut(p.description, 120) }) }));
          if (r.available.length > MAX_AVAILABLE) out.availableTruncated = r.available.length;
          out.marketplaces = r.marketplaces.map((m) => ({ name: m.name, source: m.source }));
        }
        return out;
      }),
  };

  const mods_change: AssistantTool = {
    name: "mods_change",
    description:
      "Install, uninstall, enable, disable or update a mod. kind addon: id = addon name; install needs `source` (git url or absolute folder); an installed addon runs only after the user approves its capabilities in Settings › Mods. kind plugin: id = plugin id (name@marketplace); user scope.",
    shape: { kind: z.enum(KINDS), action: z.enum(ACTIONS), id: z.string().min(1).optional(), source: addonSource.optional() },
    permission: "ask",
    title: (_c, i) => `${String(i.action)} ${String(i.kind)} ${typeof i.id === "string" ? i.id : ""}`.trim(),
    run: async (_ctx, a: { kind: (typeof KINDS)[number]; action: (typeof ACTIONS)[number]; id?: string; source?: AddonSource }) =>
      run(async () => {
        if (a.kind === "addon") {
          if (a.action === "install") {
            if (!a.source) throw new ToolError("install needs `source`.");
            return { installed: addonRow((await ad({ type: "addons.install", source: a.source })) as AddonInfo) };
          }
          if (!a.id) throw new ToolError(`${a.action} needs \`id\` (the addon name).`);
          if (a.action === "uninstall") return { uninstalled: a.id, result: await ad({ type: "addons.uninstall", name: a.id }) };
          if (a.action === "enable" || a.action === "disable") return { addon: addonRow((await ad({ type: "addons.setEnabled", name: a.id, enabled: a.action === "enable" })) as AddonInfo) };
          const check = (await ad({ type: "addons.checkUpdate", name: a.id })) as { current: string; latest: string; added: string[]; removed: string[]; error?: string };
          if (check.error) throw new ToolError(check.error);
          if (check.current === check.latest) return { upToDate: true, version: check.current };
          return { addon: addonRow((await ad({ type: "addons.update", name: a.id, sha: check.latest })) as AddonInfo), capabilitiesAdded: check.added, capabilitiesRemoved: check.removed };
        }
        if (!a.id) throw new ToolError(`${a.action} needs \`id\` (the plugin id).`);
        switch (a.action) {
          case "install":
            return pl({ type: "plugins.install", cwd, pluginId: a.id, scope: "user" });
          case "uninstall":
            return pl({ type: "plugins.uninstall", cwd, pluginId: a.id, scope: "user" });
          case "enable":
          case "disable":
            return pl({ type: "plugins.setEnabled", cwd, pluginId: a.id, enabled: a.action === "enable" });
          case "update":
            return pl({ type: "plugins.update", cwd, pluginId: a.id, scope: "user" });
        }
      }),
  };

  const mcp_list: AssistantTool = {
    name: "mcp_list",
    description: "List the MCP servers the Assistant sees (every scope; `scope` per row: user, plugin, claude.ai ...): name, status, type, command or url, tool count. Env values and headers are never shown.",
    shape: { scope: z.string().optional().describe("Only `user`") },
    permission: "allow",
    run: async (ctx, a: { scope?: string }) => {
      userOnly(a.scope);
      return run(async () => ({ servers: await mcpRows(ctx.sessionId) }));
    },
  };

  const mcp_change: AssistantTool = {
    name: "mcp_change",
    description: "Add or remove a user-scope MCP server (all projects). enable, disable and reconnect act on the Assistant's own sessions only (stored for the Assistant folder), not on the user's projects: to turn a server off everywhere, remove it. `config` is needed for add: stdio {command, args, env[KEY=value]} or http/sse {url, headers[Name: value]}. Running sessions pick a change up when restarted.",
    shape: { action: z.enum(MCP_ACTIONS), name: z.string().min(1), config: mcpConfig.optional(), scope: z.string().optional().describe("Only `user`") },
    permission: "ask",
    title: (_c, i) => `${String(i.action)} MCP server ${String(i.name)}`,
    run: async (ctx, a: { action: (typeof MCP_ACTIONS)[number]; name: string; config?: McpAddConfig; scope?: string }) => {
      userOnly(a.scope);
      return run(async () => {
        const q = live(ctx.sessionId);
        if (a.action === "add") {
          if (!a.config) throw new ToolError("add needs `config`.");
          await mcp({ type: "mcp.add", cwd, name: a.name, scope: "user", config: a.config }, q);
        } else if (a.action === "remove") await mcp({ type: "mcp.remove", cwd, name: a.name, scope: "user" }, q);
        else if (a.action === "reconnect") await mcp({ type: "mcp.reconnect", cwd, name: a.name }, q);
        else await mcp({ type: "mcp.toggle", cwd, name: a.name, enabled: a.action === "enable" }, q);
        const servers = await mcpRows(ctx.sessionId).catch(() => undefined);
        return { done: a.action, name: a.name, ...(servers && { servers }) };
      });
    },
  };

  const skills_list: AssistantTool = {
    name: "skills_list",
    description: "List the skills the Assistant sees (user scope and user plugins): name, description, source, state.",
    shape: {},
    permission: "allow",
    run: async (ctx) =>
      run(async () => {
        const r = (await skills({ type: "skills.list", cwd }, live(ctx.sessionId))) as { skills: { name: string; description: string; source: string; state: string; lockedBy?: string }[] };
        return { skills: r.skills.map((s) => ({ name: s.name, source: s.source, state: s.state, description: cut(s.description, 160), ...(s.lockedBy && { lockedBy: s.lockedBy }) })) };
      }),
  };

  const skills_change: AssistantTool = {
    name: "skills_change",
    description: "Set a skill's state: on, name-only, user-invocable-only or off. Applies to the Assistant's own folder (user scope), not to the user's projects.",
    shape: { name: z.string().min(1), state: z.enum(SKILL_STATES) },
    permission: "ask",
    title: (_c, i) => `Set skill ${String(i.name)} ${String(i.state)}`,
    run: async (ctx, a: { name: string; state: (typeof SKILL_STATES)[number] }) =>
      run(async () => {
        const r = (await skills({ type: "skills.setState", cwd, name: a.name, state: a.state }, live(ctx.sessionId))) as { skills: { name: string; state: string }[]; confirmed: boolean };
        return { name: a.name, state: r.skills.find((s) => s.name === a.name)?.state ?? a.state, confirmed: r.confirmed };
      }),
  };

  return [mods_list, mods_change, mcp_list, mcp_change, skills_list, skills_change];
};
