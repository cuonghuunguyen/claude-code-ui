// The Assistant (docs/spec.md "Assistant"): an Assistant session is a Claude session whose cwd is the daemon's assistant folder.
// It gets its own MCP server `assistant` (never the orchestration one), the user settings scope only, and its notes at each prompt.
import { createDaemonMcp } from "../daemon-mcp.ts";
import { MAX_WAIT_MS } from "../orchestration.ts";
import { createAccess } from "./access.ts";
import type { AssistantDeps } from "./deps.ts";
import { ASSISTANT_INSTRUCTIONS } from "./instructions.ts";
import { notesContext } from "./notes.ts";
import { assistantTools } from "./tools.ts";
import { createWatch } from "./watch.ts";

export const ASSISTANT_SERVER = "assistant";
type Source = { name: string; source: string };

export function createAssistant(deps: AssistantDeps) {
  const access = createAccess(deps);
  const watch = createWatch(deps, access);
  const mcp = createDaemonMcp({
    name: ASSISTANT_SERVER,
    session: deps.session,
    groups: [{ id: "assistant", enabled: () => true, instructions: ASSISTANT_INSTRUCTIONS, tools: assistantTools(deps, access, watch), timeoutMs: MAX_WAIT_MS + 60_000, engines: ["claude"] }],
  });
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
    mcpServers: (id: string) => (isAssistant(id) ? mcp.mcpServers(id, "claude") : undefined),
    toolPolicy: (tool: string, src?: Source) => mcp.toolPolicy(tool, src),
    // Sync undefined for any other server: the caller chains `??` with orchestration's and the daemon server's cards.
    permissionCard: (id: string, tool: string, input: Record<string, unknown>, src?: Source) => (src?.source === "sdk" && src.name === ASSISTANT_SERVER ? mcp.permissionCard(id, tool, input, src) : undefined),
    notesContext: (id: string) => (isAssistant(id) ? notesContext(deps.assistantDir, id) : undefined),
  };
}
export type Assistant = ReturnType<typeof createAssistant>;
