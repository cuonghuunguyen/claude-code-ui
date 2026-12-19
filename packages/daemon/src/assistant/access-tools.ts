// Assistant tool of slice "access" (docs/spec.md "Assistant: access"): `request_access` puts a card in the Assistant chat; the user's answer
// (`assistant.access`) writes the Project's override (`full`) on Approve and tells the Assistant. A card is not a permission request: it reaches the user in every mode.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ASSISTANT_NOTICE, type ClientMessage, type Part } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import type { Access } from "./access.ts";
import { sideScopeOf } from "./side-scope.ts";
import type { AssistantDeps } from "./deps.ts";
import type { AssistantToolSet } from "./tools.ts";

type Card = Extract<Part, { type: "access_request" }>;
type Pending = { sessionId: string; sideId: string; /** The Side's label; absent: this computer. */ side?: string; /** The Project path as the app lists it: the key a new override is stored under. */ path: string; card: Card; /** The Side is checking the grant: a second answer is refused meanwhile. */ settling?: boolean };
const PENDING_MAX = 10;
const REASON_MAX = 300;

function createRequests(deps: AssistantDeps, access: Access) {
  const pending = new Map<string, Pending>();

  const request = async (sessionId: string, a: { project: string; side?: string; reason: string }) => {
    const ref = await sideScopeOf(deps).projectRef(a.project, a.side);
    if (access.sideLevelOf(ref.sideId, ref.path) === "full") return { granted: true };
    const s = deps.sessions.get(sessionId);
    if (!s) throw new ToolError("This session is gone.");
    const same = [...pending].find(([, p]) => p.sessionId === sessionId && p.sideId === ref.sideId && p.path === ref.path);
    if (same) return { requestId: same[0], pending: true };
    if ([...pending.values()].filter((p) => p.sessionId === sessionId).length >= PENDING_MAX) throw new ToolError("Too many requests wait for the user: ask again after they answered.");
    const card: Card = { type: "access_request", id: randomUUID(), project: ref.name, cwd: ref.path, ...(ref.side && { side: ref.side }), reason: a.reason.replace(/\s+/g, " ").trim().slice(0, REASON_MAX), settled: false };
    pending.set(card.id, { sessionId, sideId: ref.sideId, ...(ref.side && { side: ref.side }), path: ref.path, card });
    s.emit(card);
    return { requestId: card.id, pending: true };
  };

  /** The user answered a card: the first answer wins. Resolves to an error. */
  const settle = async (sessionId: string, requestId: string, approve: boolean): Promise<{ code: string; message: string } | undefined> => {
    const p = pending.get(requestId);
    if (!p || p.sessionId !== sessionId) return { code: "not_found", message: "This request is already answered or its session was restarted." };
    if (p.settling) return { code: "not_found", message: "This request is already answered." };
    p.settling = true;
    const s = deps.sessions.get(sessionId) ?? (await deps.find(sessionId));
    if (!s) {
      p.settling = false;
      return { code: "not_found", message: "The Assistant session is gone." };
    }
    const where = p.side ? ` (${p.side})` : "";
    if (approve && p.side) {
      // A Side's own roots are its policy: ask it whether it lets Claude UI use the folder before the Hub stores the grant.
      const r = await deps.sides!.call(p.sideId, { type: "fs.list", path: p.path, reqId: "" } as ClientMessage, 10_000);
      if (r.type === "error" && (r.code === "side_not_ready" || r.code === "side_timeout")) {
        p.settling = false;
        return { code: "side_not_ready", message: `${p.side} is not running: start it, then approve again.` };
      }
      // Only `cwd_not_allowed` is the Side's roots; `path_not_allowed` of fs.list is "changed during the request" (a race): retry, not a refusal.
      if (r.type === "error" && r.code !== "cwd_not_allowed") {
        p.settling = false;
        return { code: "side_error", message: `${p.side} could not check ${p.path}: ${r.message}` };
      }
      if (r.type === "error") {
        pending.delete(requestId);
        s.emit({ ...p.card, settled: true, approved: false });
        const err = await deps.sendPrompt(s, `${ASSISTANT_NOTICE} Access to ${p.card.project}${where}: refused by ${p.side}: outside the folders Claude UI may use there.`);
        if (err) console.error(`assistant: access answer not delivered: ${err.message}`);
        return { code: "side_refused", message: `${p.side} does not allow ${p.path}: it is outside the folders Claude UI may use there.` };
      }
    }
    if (approve) {
      try {
        const { key, o } = p.side ? access.sideEntryOf(p.sideId, p.path) : access.entryOf(p.path);
        deps.appSettings.setProject(p.sideId, key ?? p.path, { ...o, assistantAccess: "full" });
        deps.broadcastSettings();
      } catch (e) {
        p.settling = false;
        return { code: "bad_settings", message: (e as Error).message };
      }
    }
    pending.delete(requestId);
    s.emit({ ...p.card, settled: true, approved: approve });
    const err = await deps.sendPrompt(s, `${ASSISTANT_NOTICE} Access to ${p.card.project}${where}: ${approve ? `approved` : "denied"}.`);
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
        "Ask the user for access to a project: you have none until they approve (see `access` in projects_list). A card in this chat asks them to approve or deny; the answer arrives as an `[claude-ui assistant notice]`. Returns at once: do not wait for it, end your turn. If you already have access the reply says granted. A project of a Side (WSL, Docker, SSH) is named by projects_list with its `side`: pass that `side` when a name or path is on several Sides.",
      shape: { project: z.string().min(1).max(4096), side: z.string().min(1).max(200).optional(), reason: z.string().trim().min(1).max(2000) },
      permission: "allow",
      searchHint: "access privacy project permission request",
      run: (ctx, a: { project: string; side?: string; reason: string }) => requests.request(ctx.sessionId, a),
    },
  ];
};
