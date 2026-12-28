// The `claude-ui` MCP server the daemon gives each session (CONTEXT.md "Daemon MCP server"): tool groups register into it.
// Claude sessions get it as an SDK server at each query start; OpenCode sessions reach the same tools through `/opencode-mcp`.
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Part } from "@claude-ui/protocol";

export const DAEMON_SERVER = "claude-ui";
/** The Assistant's own MCP server (assistant/index.ts). */
export const ASSISTANT_SERVER = "assistant";

/** The engines whose sessions get the daemon's servers. */
export type McpEngine = "claude" | "opencode" | "codex";

/** A tool's own error: its text goes back to the agent as a tool error result. */
export class ToolError extends Error {}

/** The error of a call that was stopped while its tool waited. */
export const STOPPED_CALL = "The call was stopped before it took effect.";
/** A tool with an effect asks this after its last wait, right before the effect: a Stop aborts `signal`, it does not end the handler. */
export function checkLive(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw new ToolError(STOPPED_CALL);
}

/** The rows of a batch tool's approval card (permission_request.batch). */
export type PermissionBatch = NonNullable<Extract<Part, { type: "permission_request" }>["batch"]>;
/** What an approval card says about a call (permission_request.details). */
export type PermissionDetails = NonNullable<Extract<Part, { type: "permission_request" }>["details"]>;
export type PermissionCardDetails = { details: PermissionDetails; onAllow?: () => void };
export type DaemonToolCtx = { sessionId: string; cwd: string; signal?: AbortSignal; /** Claude and Codex: the id of this call. */ toolUseId?: string };
export type DaemonTool<S extends z.ZodRawShape = z.ZodRawShape> = {
  name: string;
  description: string;
  shape: S;
  /** "allow": no permission request. "ask": the normal flow (Claude: CLI rules, mode, auto classifier; OpenCode: the mode's bash action). */
  permission: "allow" | "ask";
  /** The card title of an "ask" tool; undefined keeps the engine's own. */
  title?: (ctx: Pick<DaemonToolCtx, "sessionId" | "cwd">, input: Record<string, unknown>) => Promise<string | undefined> | string | undefined;
  /** A batch "ask" tool's card rows (permission_request.batch); undefined: the plain card. */
  batch?: (ctx: Pick<DaemonToolCtx, "sessionId" | "cwd">, input: Record<string, unknown>) => Promise<PermissionBatch | undefined> | PermissionBatch | undefined;
  /** An "ask" tool's card in words (permission_request.details), shown in place of the input. `onAllow`: the user approved this card. */
  details?: (ctx: Pick<DaemonToolCtx, "sessionId" | "cwd">, input: Record<string, unknown>) => Promise<PermissionCardDetails | undefined> | PermissionCardDetails | undefined;
  run: (ctx: DaemonToolCtx, args: z.infer<z.ZodObject<S>>) => Promise<unknown>;
  /** Claude: keep the full schema in the first prompt instead of behind tool search (the OpenCode route ignores it). */
  alwaysLoad?: boolean;
  /** Claude: words that help tool search find a deferred tool. */
  searchHint?: string;
};
export type DaemonToolGroup = {
  id: string;
  /** Read at each query start (a setting change applies to the next one). */
  enabled: () => boolean;
  instructions: string;
  tools: (Omit<DaemonTool, "run"> & { run: (ctx: DaemonToolCtx, args: any) => Promise<unknown> })[];
  /** OpenCode's MCP client timeout for this group's calls. */
  timeoutMs: number;
  /** The engines whose server carries this group (default Claude and OpenCode: Codex must be named). A group may have no tools: its `instructions` alone reach the agent. */
  engines?: McpEngine[];
};
type Source = { name: string; source: string };
type Rule = { permission: string; pattern: string; action: "allow" | "ask" | "deny" };

const forEngine = (g: DaemonToolGroup, engine: McpEngine) => (g.engines ?? ["claude", "opencode"]).includes(engine);
const ok = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 1) }] });
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

export function createDaemonMcp(deps: { /** The MCP server name (tools show as `mcp__<name>__<tool>`); default `claude-ui`. */ name?: string; groups: DaemonToolGroup[]; session: (id: string) => { cwd: string } | undefined }) {
  const active = () => deps.groups.filter((g) => g.enabled());
  const find = (name: string) => active().flatMap((g) => g.tools).find((t) => t.name === name);
  const serverName = deps.name ?? DAEMON_SERVER;
  const own = (s?: Source) => s?.source === "sdk" && s.name === serverName;
  const prefix = `mcp__${serverName}__`;

  function tools(id: string, groups: DaemonToolGroup[]) {
    return groups.flatMap((g) =>
      g.tools.map((t) =>
        tool(t.name, t.description, t.shape, async (args, extra) => {
          const parsed = z.object(t.shape).safeParse(args);
          if (!parsed.success) return fail(`Invalid input: ${z.prettifyError(parsed.error)}`);
          const s = deps.session(id);
          if (!s) return fail("This session is gone.");
          try {
            const e = extra as { signal?: AbortSignal; _meta?: Record<string, unknown> } | undefined;
            const toolUseId = e?._meta?.["claudecode/toolUseId"];
            return ok(await t.run({ sessionId: id, cwd: s.cwd, signal: e?.signal, ...(typeof toolUseId === "string" && { toolUseId }) }, parsed.data));
          } catch (err) {
            if (err instanceof ToolError) return fail(err.message);
            console.error(`${serverName}: ${t.name} failed:`, err);
            return fail(`${t.name} failed: ${(err as Error).message}`);
          }
        }, { ...(t.alwaysLoad !== undefined && { alwaysLoad: t.alwaysLoad }), ...(t.searchHint !== undefined && { searchHint: t.searchHint }) }),
      ),
    );
  }
  const groupsOf = (engine: McpEngine) => active().filter((g) => forEngine(g, engine));
  const build = (id: string, engine: McpEngine) => {
    const groups = groupsOf(engine);
    if (!groups.length) return undefined;
    return createSdkMcpServer({ name: serverName, version: "1.0.0", instructions: groups.map((g) => g.instructions).join("\n\n"), tools: tools(id, groups) });
  };

  return {
    /** The server for a new query of session `id` (`engine`: whose groups; OpenCode only asks whether to attach); undefined while no group of that engine is enabled. */
    mcpServers(id: string, engine: McpEngine = "claude"): Record<string, McpSdkServerConfigWithInstance> | undefined {
      const server = build(id, engine);
      return server && { [serverName]: server };
    },
    /** A new server instance for session `id`: one per MCP client session of its OpenCode route. */
    mcpServerFor: (id: string, engine: McpEngine = "opencode") => build(id, engine)?.instance,
    /** The tools of session `id` without a server, for a caller that needs the result of a call it stopped: MCP drops that one. */
    toolsFor: (id: string, engine: McpEngine) => tools(id, groupsOf(engine)),
    /** "allow" for a tool that needs no permission; keyed on the server's source: a configured server of the same name never gets it. */
    toolPolicy(toolName: string, mcpServer?: Source): "allow" | undefined {
      if (!own(mcpServer) || !toolName.startsWith(prefix)) return undefined;
      return find(toolName.slice(prefix.length))?.permission === "allow" ? "allow" : undefined;
    },
    /** The card of an "ask" tool: its title (the input stays). */
    async permissionCard(id: string, toolName: string, input: Record<string, unknown>, mcpServer?: Source): Promise<{ input: Record<string, unknown>; title: string; batch?: PermissionBatch; details?: PermissionDetails; onAllow?: () => void } | undefined> {
      if (!own(mcpServer) || !toolName.startsWith(prefix)) return undefined;
      const t = find(toolName.slice(prefix.length));
      const s = deps.session(id);
      if (!t?.title || !s) return undefined;
      const title = await t.title({ sessionId: id, cwd: s.cwd }, input);
      if (title === undefined) return undefined;
      const batch = await t.batch?.({ sessionId: id, cwd: s.cwd }, input);
      const details = await t.details?.({ sessionId: id, cwd: s.cwd }, input);
      return { input, title, ...(batch && { batch }), ...details };
    },
    /** OpenCode's rules for the session's own server `name` (its tool keys are `<name>_<tool>`): allow-tools allow, ask-tools take the mode's action. */
    openCodeRules(name: string, askAction: "ask" | "allow" | "deny"): Rule[] {
      return deps.groups.filter((g) => forEngine(g, "opencode")).flatMap((g) => g.tools).map((t) => ({ permission: `${name}_${t.name}`, pattern: "*", action: t.permission === "allow" ? ("allow" as const) : askAction }));
    },
    /** The longest timeout of the enabled groups (OpenCode's MCP client). */
    timeoutMs: () => Math.max(60_000, ...active().map((g) => g.timeoutMs)),
  };
}
export type DaemonMcp = ReturnType<typeof createDaemonMcp>;
