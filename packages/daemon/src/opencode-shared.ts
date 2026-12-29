// What the OpenCode 1 and OpenCode 2 adapters share (ADR 0015): the daemon's MCP servers a session attaches to OpenCode (their names, which apply, their
// timeouts), the permission cards of their tools and the wait for a running call. Only code that is the same for both versions lives here.
import { isAside } from "./aside.ts";
import { ASSISTANT_SERVER, DAEMON_SERVER, type McpEngine, type PermissionDetails } from "./daemon-mcp.ts";
import { MAX_WAIT_MS } from "./orchestration.ts";
import type { SessionOpts } from "./session.ts";

/** The daemon's MCP servers a session attaches to OpenCode: orchestration, `claude-ui` (daemon-mcp.ts) and the Assistant's own `assistant`. */
export type McpServerKey = "orchestration" | typeof DAEMON_SERVER | typeof ASSISTANT_SERVER;
export const MCP_KEYS: McpServerKey[] = ["orchestration", DAEMON_SERVER, ASSISTANT_SERVER];
/** The name of a session's MCP server in OpenCode; its tool keys are `<name>_<tool>` (fit OpenCode's tool name limit). */
export const mcpName = (id: string, server: McpServerKey = "orchestration") => `${server}-${id.slice(-10)}`;
export const WORKER_START = "mcp__orchestration__worker_start";
export const ORCHESTRATION = { name: "orchestration", source: "sdk" };

/** The servers that apply to session `id`: the ones `mcpServers` binds to it (orchestration on, a claude-ui tool group enabled); an unkept Aside gets no orchestration. */
export function mcpKeys(opts: SessionOpts, id: string, engine: McpEngine = "opencode"): McpServerKey[] {
  const noWorkers = isAside(opts, id);
  return Object.keys(opts.mcpServers?.(id, engine) ?? {}).filter((k): k is McpServerKey => (MCP_KEYS as string[]).includes(k) && !(k === "orchestration" && noWorkers));
}
/** OpenCode's MCP client timeout for a server's calls (`worker_wait` waits up to MAX_WAIT_MS). */
export const mcpTimeoutMs = (key: McpServerKey, opts: SessionOpts) => (key === "orchestration" ? MAX_WAIT_MS + 60_000 : key === ASSISTANT_SERVER ? (opts.assistantMcp?.timeoutMs() ?? MAX_WAIT_MS + 60_000) : (opts.daemonMcp?.timeoutMs() ?? 120_000));

/** The tools whose asks `showDaemonCard` handles: worker_start and the claude-ui and assistant servers'. Auto mode never decides them (the user's gate on workers; cards with side effects). */
export const isDaemonCardTool = (tool: string) => tool === WORKER_START || tool.startsWith(`mcp__${DAEMON_SERVER}__`) || tool.startsWith(`mcp__${ASSISTANT_SERVER}__`);

/** No "always" rule on the card: worker_start, and a claude-ui tool that asks in every mode (scheduled tasks). */
export const noAlways = (opts: SessionOpts, tool: string) => tool === WORKER_START || !!opts.alwaysAsks?.(tool, { name: DAEMON_SERVER, source: "sdk" });

/**
 * The card of a permission request for a daemon tool (`tool` as Claude names it): a claude-ui tool that asks gets its card title (terminal and command);
 * `worker_start` over a limit gets no card (`allowOnce`: the call runs and the tool repeats the refusal, orchestration.ts preflight), else the orchestration
 * card (title, `onAllow`). `show` runs only while `pending()`. False when the tool is neither: the caller shows its own card.
 */
export function showDaemonCard(o: { opts: SessionOpts; id: string; tool: string; input: Record<string, unknown>; pending: () => boolean; show: (title?: string, onAllow?: () => void, details?: PermissionDetails) => void; allowOnce: () => void }): boolean {
  const { opts, id, tool, input } = o;
  if (!isDaemonCardTool(tool)) return false;
  const source = tool === WORKER_START ? ORCHESTRATION : { name: tool.startsWith(`mcp__${ASSISTANT_SERVER}__`) ? ASSISTANT_SERVER : DAEMON_SERVER, source: "sdk" };
  if (opts.preflight?.(id, tool, input, source) !== undefined) return (o.allowOnce(), true);
  void Promise.resolve(opts.permissionCard?.(id, tool, input, source))
    .catch(() => undefined)
    .then((card) => o.pending() && o.show(card?.title, card?.onAllow, card?.details));
  return true;
}

/** The running call a run belongs to (`find` reads the mapper). Its event may come after the tool request, so it is awaited a moment. */
export async function findCall(find: () => string | undefined) {
  for (let i = 0; i < 20; i++) {
    const id = find();
    if (id || i === 19) return id;
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** OpenCode's wildcard: `*` any text, `?` one character, the whole name must match. */
export const wild = (pattern: string, name: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "s").test(name);
