// Assistant tool of slice "access" (docs/spec.md "Assistant: access"): `request_access` puts a card in the Assistant chat; the user's answer
// (`assistant.access`) writes the Project's override and tells the Assistant. A card is not a permission request: it reaches the user in every mode.
import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { z } from "zod";
import { ASSISTANT_NOTICE, LOCAL_SIDE, type Part } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import type { Access } from "./access.ts";
import type { AssistantDeps } from "./deps.ts";
import type { AssistantToolSet } from "./tools.ts";

type Card = Extract<Part, { type: "access_request" }>;
type Pending = { sessionId: string; /** The Project path as the app lists it: the key a new override is stored under. */ path: string; card: Card };
const PENDING_MAX = 10;
const REASON_MAX = 300;

function createRequests(deps: AssistantDeps, access: Access) {
  const pending = new Map<string, Pending>();

  /** The Project of `project` (name or path) among those the Assistant may know (not None). */
  async function projectOf(project: string) {
    const list = (await deps.list()).projects.filter((p) => access.levelOf(p) !== "none");
    const canon = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
    const named = list.filter((p) => basename(p) === project || canon(p) === canon(project));
    if (named.length > 1) throw new ToolError(`Several projects are named ${project}: give the path (${named.join(", ")})`);
    if (!named[0]) throw new ToolError("unknown project or session");
    return named[0];
  }

  const request = async (sessionId: string, a: { project: string; level: "full" | "status"; reason: string }) => {
    const path = await projectOf(a.project);
    const current = access.levelOf(path);
    if (access.covers(current, a.level)) return { granted: true, level: current };
    const s = deps.sessions.get(sessionId);
    if (!s) throw new ToolError("This session is gone.");
    const same = [...pending].find(([, p]) => p.sessionId === sessionId && p.path === path && p.card.level === a.level);
    if (same) return { requestId: same[0], pending: true };
    if ([...pending.values()].filter((p) => p.sessionId === sessionId).length >= PENDING_MAX) throw new ToolError("Too many requests wait for the user: ask again after they answered.");
    const card: Card = { type: "access_request", id: randomUUID(), project: basename(path), cwd: path, level: a.level, reason: a.reason.replace(/\s+/g, " ").trim().slice(0, REASON_MAX), settled: false };
    pending.set(card.id, { sessionId, path, card });
    s.emit(card);
    return { requestId: card.id, pending: true };
  };

  /** The user answered a card: the first answer wins. Resolves to an error. */
  const settle = async (sessionId: string, requestId: string, approve: boolean): Promise<{ code: string; message: string } | undefined> => {
    const p = pending.get(requestId);
    if (!p || p.sessionId !== sessionId) return { code: "not_found", message: "This request is already answered or its session was restarted." };
    const s = deps.sessions.get(sessionId) ?? (await deps.find(sessionId));
    if (!s) return { code: "not_found", message: "The Assistant session is gone." };
    if (!pending.delete(requestId)) return { code: "not_found", message: "This request is already answered." };
    if (approve) {
      try {
        const { key, o } = access.entryOf(p.path);
        deps.appSettings.setProject(LOCAL_SIDE, key ?? p.path, { ...o, assistantAccess: p.card.level });
        deps.broadcastSettings();
      } catch (e) {
        pending.set(requestId, p);
        return { code: "bad_settings", message: (e as Error).message };
      }
    }
    s.emit({ ...p.card, settled: true, approved: approve });
    const err = await deps.sendPrompt(s, `${ASSISTANT_NOTICE} Access to ${p.card.project}: ${approve ? `approved (${p.card.level})` : "denied"}.`);
    if (err) console.error(`assistant: access answer not delivered: ${err.message}`);
    return undefined;
  };
  return { request, settle };
}
type Requests = ReturnType<typeof createRequests>;

// One state per Assistant: the tool (via tools.ts) and the `assistant.access` handler (via index.ts) share it.
const states = new WeakMap<AssistantDeps, Requests>();
export const requestsOf = (deps: AssistantDeps, access: Access): Requests => {
  let r = states.get(deps);
  if (!r) states.set(deps, (r = createRequests(deps, access)));
  return r;
};

export const accessTools: AssistantToolSet = (deps, access) => {
  const requests = requestsOf(deps, access);
  return [
    {
      name: "request_access",
      description:
        "Ask the user for more access to a project that is on Status only (you see its name, sessions' titles and states, nothing else). A card in this chat asks the user to approve or deny; the answer arrives as an `[claude-ui assistant notice]`. Returns at once: do not wait for it, end your turn. `level`: full or status. If the access already covers it, the reply says granted.",
      shape: { project: z.string().min(1).max(4096), level: z.enum(["full", "status"]), reason: z.string().trim().min(1).max(2000) },
      permission: "allow",
      searchHint: "access privacy status full project permission",
      run: (ctx, a: { project: string; level: "full" | "status"; reason: string }) => requests.request(ctx.sessionId, a),
    },
  ];
};
