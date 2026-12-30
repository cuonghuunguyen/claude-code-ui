// The Assistant (docs/spec.md "Assistant"): an Assistant session is a Claude session whose cwd is the daemon's assistant folder.
// It gets its own MCP server `assistant` (never the orchestration one), the user settings scope only, and its notes at each prompt.
import { ASSISTANT_SERVER, createDaemonMcp, type DaemonToolCtx } from "../daemon-mcp.ts";
import { MAX_WAIT_MS } from "../orchestration.ts";
import { createAccess } from "./access.ts";
import { requestsOf } from "./access-tools.ts";
import type { AssistantDeps } from "./deps.ts";
import { ASSISTANT_INSTRUCTIONS } from "./instructions.ts";
import { notesContext } from "./notes.ts";
import { assistantTools } from "./tools.ts";
import { createWatch } from "./watch.ts";

export { ASSISTANT_SERVER };
type Source = { name: string; source: string };

export function createAssistant(deps: AssistantDeps) {
  const access = createAccess(deps);
  const watch = createWatch(deps, access);
  // A /clear moves the conversation to a new session id while the live query keeps the old one: every tool acts for the heir.
  // Every tool runs as the Assistant's engine and provider (access.ts): resolved here, at each call, so a model switch applies at once.
  // A card that asks about access needs the same context as the run.
  const as = async <T,>(sessionId: string, fn: (id: string) => T): Promise<Awaited<T>> => {
    const id = watch.current(sessionId);
    await deps.resolveProvider(id);
    return await access.runAs(id, () => fn(id));
  };
  const tools = assistantTools(deps, access, watch).map((t) => {
    const { details, title } = t;
    return {
      ...t,
      run: (ctx: DaemonToolCtx, a: unknown) => as(ctx.sessionId, (id) => t.run({ ...ctx, sessionId: id }, a)),
      // Their title looks at access too.
      ...(details && {
        details: (ctx: Pick<DaemonToolCtx, "sessionId" | "cwd">, i: Record<string, unknown>) => as(ctx.sessionId, (id) => details({ ...ctx, sessionId: id }, i)),
        ...(title && { title: (ctx: Pick<DaemonToolCtx, "sessionId" | "cwd">, i: Record<string, unknown>) => as(ctx.sessionId, (id) => title({ ...ctx, sessionId: id }, i)) }),
      }),
    };
  });
  const mcp = createDaemonMcp({
    name: ASSISTANT_SERVER,
    session: deps.session,
    groups: [{ id: "assistant", enabled: () => true, instructions: ASSISTANT_INSTRUCTIONS, tools, timeoutMs: MAX_WAIT_MS + 60_000, engines: ["claude", "opencode"] }],
  });
  const requests = requestsOf(deps, access);
  const isAssistant = (id: string) => !!deps.links.get(id)?.assistant;
  return {
    dir: deps.assistantDir,
    access,
    isAssistant,
    /** Watch (docs/spec.md "Assistant: watch"): server.ts feeds it every tracked session's events and its /clear and delete hand-overs. */
    observe: watch.observe,
    handOver: watch.handOver,
    forget: watch.forget,
    shutdown: watch.shutdown,
    /** The `assistant` server for a query of session `id`; only an Assistant session has it. */
    mcpServers: (id: string, engine: "claude" | "opencode" = "claude") => {
      if (!isAssistant(id)) return undefined;
      // A query that starts for `id` acts for `id`, also when an earlier /clear handed its conversation over. OpenCode asks before each prompt: its route's initialize releases (`mcpServerFor`).
      if (engine === "claude") watch.release(id);
      void deps.resolveProvider(id);
      return mcp.mcpServers(id, engine);
    },
    /** A new server instance for the OpenCode route of Assistant session `id`. */
    mcpServerFor: (id: string) => {
      if (!isAssistant(id)) return undefined;
      watch.release(id);
      void deps.resolveProvider(id);
      return mcp.mcpServerFor(id);
    },
    openCodeRules: (name: string, ask: "ask" | "allow" | "deny") => mcp.openCodeRules(name, ask),
    timeoutMs: () => mcp.timeoutMs(),
    /** Why the call is refused before any card. */
    preflight: (id: string, tool: string, src?: Source) => (isAssistant(id) ? mcp.preflight(id, tool, src) : undefined),
    toolPolicy: (tool: string, src?: Source) => mcp.toolPolicy(tool, src),
    // Sync undefined for any other server: the caller chains `??` with orchestration's and the daemon server's cards.
    permissionCard: (id: string, tool: string, input: Record<string, unknown>, src?: Source) => (src?.source === "sdk" && src.name === ASSISTANT_SERVER ? mcp.permissionCard(id, tool, input, src) : undefined),
    /** The user's answer to an `access_request` card of Assistant session `sessionId`. Resolves to an error. */
    settleAccess: (sessionId: string, requestId: string, approve: boolean, items?: string[]) => (isAssistant(sessionId) ? requests.settle(sessionId, requestId, approve, items) : Promise.resolve({ code: "not_found", message: "Not an Assistant session." })),
    /** The user's Unwatch of Assistant session `sessionId` (`assistant.unwatch`): `ids` absent = all. */
    unwatch: (sessionId: string, ids?: string[]): { unwatched: string[] } | { code: string; message: string } => (isAssistant(sessionId) ? { unwatched: watch.unwatchByUser(sessionId, ids) } : { code: "not_found", message: "Not an Assistant session." }),
    notesContext: (id: string) => (isAssistant(id) ? notesContext(deps.assistantDir, id) : undefined),
  };
}
export type Assistant = ReturnType<typeof createAssistant>;
