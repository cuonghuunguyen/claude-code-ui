// Area: the project configuration panels of a working directory: MCP servers, plugins, marketplaces and skills.
import { statSync } from "node:fs";
import type { ConfigTypes } from "./areas.ts";
import { EngineError } from "./engine-catalogue.ts";
import { BackgroundRunningError } from "./engine.ts";
import { ConfigError, type McpRequest, type SkillsRequest } from "./config.ts";
import type { DaemonContext } from "./daemon-context.ts";
import type { Area, Connection, Handlers, Msg, Respond } from "./dispatch.ts";
import { isRedirectBase } from "./mcp-callback.ts";
import type { PluginsRequest } from "./plugins.ts";

export type ConfigAreaContext = Pick<DaemonContext, "allowed" | "missingInRoots" | "config" | "claudeSettings" | "plugins" | "commandCache" | "sessions" | "catalogues" | "mcpCallbacks">;

export function createConfigArea(ctx: ConfigAreaContext, conn: Pick<Connection, "sameHost" | "fromHub">): Area<ConfigTypes> {
  const { allowed, missingInRoots, config, claudeSettings, plugins, commandCache, sessions, catalogues, mcpCallbacks } = ctx;
  /** The canonical folder of a request; undefined when the request was refused. */
  const folder = (path: string, res: Respond): string | undefined => {
    if (missingInRoots(path))
      return void res.fail("bad_cwd", `Working directory not found: ${path}. If this session's folder was deleted, re-open the project and try again.`);
    const cwd = allowed(path);
    if (!cwd || !statSync(cwd).isDirectory()) return void res.fail("cwd_not_allowed", `not a directory inside the allowlisted roots: ${path}`);
    return cwd;
  };

  const memory = async (msg: Msg<"memory.list">, res: Respond) => {
    const cwd = folder(msg.cwd, res);
    if (!cwd) return;
    const s = typeof msg.sessionId === "string" ? sessions.get(msg.sessionId) : undefined;
    const engine = (s ? s.info().engine : undefined) ?? msg.engine ?? "claude";
    const c = catalogues.byName(engine);
    const off = c?.off?.();
    if (off) return res.fail(off.code, off.message);
    if (!c?.memoryFiles) return res.fail("config_unsupported", `The ${engine} engine lists no instruction files.`);
    try {
      return res.reply({ files: await c.memoryFiles(cwd, s?.cwd === cwd ? s : undefined) });
    } catch (e) {
      return res.fail("config_failed", (e as Error).message);
    }
  };

  /** Claude Code's own settings: of the project `cwd` when given, else of the user alone. */
  const engineConfig = async (msg: Msg<"engineConfig.get" | "engineConfig.set">, res: Respond) => {
    const cwd = msg.cwd === undefined ? undefined : folder(msg.cwd, res);
    if (msg.cwd !== undefined && !cwd) return;
    try {
      if (msg.type === "engineConfig.get") return res.reply(await claudeSettings.get(cwd));
      const r = await claudeSettings.set(cwd, String(msg.key), String(msg.value));
      // The output style and the model change what a new session lists.
      commandCache.clear();
      return res.reply(r);
    } catch (e) {
      return res.fail(e instanceof ConfigError ? e.code : "config_failed", (e as Error).message);
    }
  };

  const request = async (msg: Msg<"mcp.list" | "mcp.toggle" | "mcp.reconnect" | "mcp.authenticate" | "mcp.oauthCallback" | "mcp.clearAuth" | "mcp.add" | "mcp.remove" | "plugins.list" | "plugins.install" | "plugins.uninstall" | "plugins.setEnabled" | "plugins.update" | "plugins.reload" | "plugins.restart" | "marketplace.list" | "marketplace.add" | "marketplace.remove" | "marketplace.update" | "skills.list" | "skills.setState">, res: Respond) => {
    // Only a redirect address of the shape a Hub sends reaches an Engine.
    if (msg.type === "mcp.authenticate" && msg.redirectUri !== undefined && !isRedirectBase(msg.redirectUri)) msg = { ...msg, redirectUri: undefined };
    const cwd = folder(msg.cwd, res);
    if (!cwd) return;
    // The session's running query when it runs in that project; otherwise the project's config query.
    const s = "sessionId" in msg && typeof msg.sessionId === "string" ? sessions.get(msg.sessionId) : undefined;
    // The Engine of the request: the live session's, else the one the client shows, else Claude (an older client). Only OpenCode answers config requests besides Claude.
    const engine = (s ? s.info().engine : undefined) ?? ("engine" in msg ? msg.engine : undefined) ?? "claude";
    // Without a session ID the dispatch does not see the Engine: a read would start a turned off one.
    const off = catalogues.byName(engine)?.off?.();
    if (off) return res.fail(off.code, off.message);
    const plugin = !msg.type.startsWith("mcp.") && !msg.type.startsWith("skills.");
    if (plugin && engine !== "claude")
      try {
        const c = catalogues.byName(engine)?.config;
        if (!c) return res.fail("config_unsupported", `The ${engine} engine has no Plugins dialog.`);
        const r = await c.plugins(msg as Parameters<typeof c.plugins>[0], cwd);
        if (!msg.type.endsWith(".list")) commandCache.clear();
        return res.reply(r);
      } catch (e) {
        return res.fail(e instanceof EngineError || e instanceof ConfigError ? e.code : "plugins_failed", (e as Error).message);
      }
    if (plugin)
      try {
        const r = await plugins.handle(msg as PluginsRequest, cwd);
        if (!msg.type.endsWith(".list")) commandCache.clear();
        return res.reply(r);
      } catch (e) {
        return res.fail(e instanceof ConfigError || e instanceof BackgroundRunningError ? e.code : "plugins_failed", (e as Error).message);
      }
    if (engine !== "claude")
      try {
        const c = catalogues.byName(engine)?.config;
        if (!c) return res.fail("config_unsupported", `The ${engine} engine has no ${msg.type.startsWith("skills.") ? "skills" : "MCP servers"} dialog.`);
        if (msg.type.startsWith("skills.")) {
          const r = await c.skills(msg as Parameters<typeof c.skills>[0], cwd);
          if (msg.type === "skills.setState") commandCache.clear();
          return res.reply(r);
        }
        return res.reply(await c.mcp(msg as Parameters<typeof c.mcp>[0], cwd, { local: conn.sameHost, page: conn.sameHost && !conn.fromHub }));
      } catch (e) {
        return res.fail(e instanceof EngineError || e instanceof ConfigError ? e.code : msg.type.startsWith("skills.") ? "skills_failed" : "mcp_failed", (e as Error).message);
      }
    try {
      const live = s?.cwd === cwd ? s.claudeQuery() : undefined;
      const r = msg.type.startsWith("skills.") ? await config.skills(msg as SkillsRequest, cwd, live) : await config.mcp(msg as McpRequest, cwd, live);
      if (msg.type === "skills.setState") commandCache.clear();
      return res.reply(r);
    } catch (e) {
      return res.fail(e instanceof ConfigError ? e.code : msg.type.startsWith("skills.") ? "skills_failed" : "mcp_failed", (e as Error).message);
    }
  };

  const handlers: Handlers<ConfigTypes> = {
    "memory.list": memory,
    "engineConfig.get": engineConfig,
    "engineConfig.set": engineConfig,
    "mcp.authResult": (msg, res) => res.reply(mcpCallbacks.result(msg.id)),
    "mcp.list": request,
    "mcp.toggle": request,
    "mcp.reconnect": request,
    "mcp.authenticate": request,
    "mcp.oauthCallback": request,
    "mcp.clearAuth": request,
    "mcp.add": request,
    "mcp.remove": request,
    "plugins.list": request,
    "plugins.install": request,
    "plugins.uninstall": request,
    "plugins.setEnabled": request,
    "plugins.update": request,
    "plugins.reload": request,
    "plugins.restart": request,
    "marketplace.list": request,
    "marketplace.add": request,
    "marketplace.remove": request,
    "marketplace.update": request,
    "skills.list": request,
    "skills.setState": request,
  };
  return { handlers };
}
