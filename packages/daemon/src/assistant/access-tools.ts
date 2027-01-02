// Assistant tool of slice "access" (docs/spec.md "Assistant: access"): `request_access` puts a card in the Assistant chat; the user's answer
// (`assistant.access`) writes the Project's override (`full`) on Approve and tells the Assistant. A card is not a permission request: it reaches the user in every mode.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ASSISTANT_NOTICE, assistantProviderLabel, assistantProvidersOf, type ClientMessage, type Part } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import type { Access } from "./access.ts";
import { BATCH, eachItem, exactlyOne } from "./batch.ts";
import { sideScopeOf } from "./side-scope.ts";
import type { Session } from "../session.ts";
import type { AssistantDeps } from "./deps.ts";
import type { AssistantToolSet } from "./tools.ts";

/** A project of `request_access` `projects`: a name or path, or with the Side it is on. */
type ProjectArg = string | { project: string; side?: string };
type Card = Extract<Part, { type: "access_request" }>;
/** One project of a card (a single card has one, with the card's id). */
type Row = { id: string; sideId: string; /** The Side's label; absent: this computer. */ side?: string; /** The Project path as the app lists it: the key a new override is stored under. */ path: string; project: string; /** The engine/provider key the grant is for (`claude`, `opencode/<provider>`). */ key: string };
type Pending = { sessionId: string; rows: Row[]; card: Card; /** The Side is checking the grant: a second answer is refused meanwhile. */ settling?: boolean };
type Grant = { ok: true } | { ok: false; code: "side_not_ready" | "side_error" | "side_refused" | "bad_settings"; message: string };
const PENDING_MAX = 10;
const REASON_MAX = 300;

function createRequests(deps: AssistantDeps, access: Access) {
  const pending = new Map<string, Pending>();

  /** The id of a waiting card of this session that already asks for this project. */
  const waiting = (sessionId: string, ref: { sideId: string; path: string }, key: string) => [...pending].find(([, p]) => p.sessionId === sessionId && p.rows.some((r) => r.sideId === ref.sideId && r.path === ref.path && r.key === key));
  /** The engine/provider key of the asking Assistant; a request without one is refused (fail closed). */
  const keyOf = (sessionId: string): string => {
    const key = access.providerOf(sessionId);
    if (!key) throw new ToolError("The provider of your model is not known: pick a model with a provider, then ask again.");
    return key;
  };
  /** The provider part of a card or row: absent for Claude. */
  const providerField = (key: string) => (key === "claude" ? {} : { provider: key });

  const request = async (sessionId: string, a: { project: string; side?: string; reason: string }) => {
    const ref = await sideScopeOf(deps).projectRef(a.project, a.side);
    if (access.sideLevelOf(ref.sideId, ref.path, sessionId) === "full") return { granted: true };
    const key = keyOf(sessionId);
    const s = deps.sessions.get(sessionId);
    if (!s) throw new ToolError("This session is gone.");
    const same = waiting(sessionId, ref, key);
    if (same) return { requestId: same[0], pending: true };
    if ([...pending.values()].filter((p) => p.sessionId === sessionId).length >= PENDING_MAX) throw new ToolError("Too many requests wait for the user: ask again after they answered.");
    const card: Card = { type: "access_request", id: randomUUID(), project: ref.name, cwd: ref.path, ...(ref.side && { side: ref.side }), ...providerField(key), reason: a.reason.replace(/\s+/g, " ").trim().slice(0, REASON_MAX), settled: false };
    pending.set(card.id, { sessionId, rows: [{ id: card.id, sideId: ref.sideId, ...(ref.side && { side: ref.side }), path: ref.path, project: ref.name, key }], card });
    s.emit(card);
    return { requestId: card.id, pending: true };
  };

  /** Several projects in one card (GH-1288), each local or of a Side: per-project results; granted and already-asked projects stay off the card. */
  const requestMany = async (sessionId: string, a: { projects: ProjectArg[]; reason: string }) => {
    const s = deps.sessions.get(sessionId);
    if (!s) throw new ToolError("This session is gone.");
    const key = keyOf(sessionId);
    const scope = sideScopeOf(deps);
    const lists = await scope.sideLists();
    const rows: Row[] = [];
    const results = await eachItem(a.projects.map((p) => (typeof p === "string" ? p : p.project)), "project", async (name, i) => {
      const given = a.projects[i]!;
      const ref = await scope.projectRef(name, typeof given === "string" ? undefined : given.side, lists);
      if (access.sideLevelOf(ref.sideId, ref.path, sessionId) === "full") return { granted: true };
      const same = waiting(sessionId, ref, key);
      if (same) return { pending: true, requestId: same[0] };
      // Two names of one project: one row.
      if (!rows.some((r) => r.sideId === ref.sideId && r.path === ref.path)) rows.push({ id: randomUUID(), sideId: ref.sideId, ...(ref.side && { side: ref.side }), path: ref.path, project: ref.name, key });
      return { pending: true };
    }, "request_access", [], true);
    if (!rows.length) return { results };
    if ([...pending.values()].filter((p) => p.sessionId === sessionId).length >= PENDING_MAX) throw new ToolError("Too many requests wait for the user: ask again after they answered.");
    const first = rows[0]!;
    const card: Card = {
      type: "access_request",
      id: randomUUID(),
      project: first.project,
      cwd: first.path,
      ...(first.side && { side: first.side }),
      ...providerField(key),
      reason: a.reason.replace(/\s+/g, " ").trim().slice(0, REASON_MAX),
      settled: false,
      items: rows.map((r) => ({ id: r.id, project: r.project, cwd: r.path, ...(r.side && { side: r.side }) })),
    };
    pending.set(card.id, { sessionId, rows, card });
    s.emit(card);
    for (const r of results) if (r.ok && r.pending && r.requestId === undefined) r.requestId = card.id;
    return { requestId: card.id, results };
  };

  /** Grants one project: a Side's own roots are its policy, so the Side is asked whether it lets Claude UI use the folder before the Hub stores the grant. Does not broadcast the settings: the caller does. */
  async function grantRow(row: Row): Promise<Grant> {
    if (row.side) {
      const r = await deps.sides!.call(row.sideId, { type: "fs.list", path: row.path, reqId: "" } as ClientMessage, 10_000);
      if (r.type === "error" && (r.code === "side_not_ready" || r.code === "side_timeout")) return { ok: false, code: "side_not_ready", message: `${row.side} is not running: start it, then approve again.` };
      // Only `cwd_not_allowed` is the Side's roots; `path_not_allowed` of fs.list is "changed during the request" (a race): retry, not a refusal.
      if (r.type === "error" && r.code !== "cwd_not_allowed") return { ok: false, code: "side_error", message: `${row.side} could not check ${row.path}: ${r.message}` };
      if (r.type === "error") return { ok: false, code: "side_refused", message: `${row.side} does not allow ${row.path}: it is outside the folders Claude UI may use there.` };
    }
    try {
      const { key: stored, o } = row.side ? access.sideEntryOf(row.sideId, row.path) : access.entryOf(row.path);
      // The providers already granted stay; a Project with no access starts with this one only.
      const next = [...new Set([...assistantProvidersOf(o), row.key])];
      const claudeOnly = next.length === 1 && next[0] === "claude";
      deps.appSettings.setProject(row.sideId, stored ?? row.path, { ...o, assistantAccess: "full", assistantProviders: claudeOnly ? undefined : next });
      return { ok: true };
    } catch (e) {
      return { ok: false, code: "bad_settings", message: (e as Error).message };
    }
  }

  const notify = async (s: Session, text: string) => {
    const err = await deps.sessions.prompt(s, `${ASSISTANT_NOTICE} ${text}`);
    if (err) console.error(`assistant: access answer not delivered: ${err.message}`);
  };

  /** A card with items: each ticked row goes through the single path's grant (Side check included) on its own, a failed one does not stop the others; one notice. */
  async function settleMany(s: Session, requestId: string, p: Pending, ticked: string[]) {
    const items: NonNullable<Card["items"]> = [];
    let wrote = false;
    for (const it of p.card.items!) {
      const row = p.rows.find((r) => r.id === it.id)!;
      if (!ticked.includes(it.id)) {
        items.push({ ...it, approved: false });
        continue;
      }
      const g = await grantRow(row);
      if (g.ok) wrote = true;
      items.push(g.ok ? { ...it, approved: true } : { ...it, approved: false, error: g.message });
    }
    if (wrote) deps.broadcastSettings();
    pending.delete(requestId);
    s.emit({ ...p.card, settled: true, approved: items.some((i) => i.approved), items });
    const via = p.rows[0]!.key === "claude" ? "" : ` for ${assistantProviderLabel(p.rows[0]!.key)}`;
    const text = items.map((i) => `${i.project}${i.side ? ` (${i.side})` : ""}${via} ${i.error ? `not granted (${i.error})` : i.approved ? "approved" : "denied"}`).join(", ");
    await notify(s, `Access: ${text}.`);
    return undefined;
  }

  /** The user answered a card: the first answer wins. `items`: the ids of the approved rows of a card with items (absent with `approve`: all). Resolves to an error. */
  const settle = async (sessionId: string, requestId: string, approve: boolean, items?: string[]): Promise<{ code: string; message: string } | undefined> => {
    const p = pending.get(requestId);
    if (!p || p.sessionId !== sessionId) return { code: "not_found", message: "This request is already answered or its session was restarted." };
    if (p.settling) return { code: "not_found", message: "This request is already answered." };
    if (p.card.items && items?.some((i) => !p.rows.some((r) => r.id === i))) return { code: "bad_request", message: "unknown item" };
    p.settling = true;
    const s = deps.sessions.get(sessionId) ?? (await deps.sessions.find(sessionId));
    if (!s) {
      p.settling = false;
      return { code: "not_found", message: "The Assistant session is gone." };
    }
    if (p.card.items) return settleMany(s, requestId, p, approve ? (items ?? p.rows.map((r) => r.id)) : []);
    const row = p.rows[0]!;
    const where = `${row.side ? ` (${row.side})` : ""}${row.key === "claude" ? "" : ` for ${assistantProviderLabel(row.key)}`}`;
    if (approve) {
      const g = await grantRow(row);
      if (!g.ok && g.code === "side_refused") {
        pending.delete(requestId);
        s.emit({ ...p.card, settled: true, approved: false });
        await notify(s, `Access to ${p.card.project}${where}: refused by ${row.side}: outside the folders Claude UI may use there.`);
        return { code: g.code, message: g.message };
      }
      if (!g.ok) {
        p.settling = false;
        return { code: g.code, message: g.message };
      }
      deps.broadcastSettings();
    }
    pending.delete(requestId);
    s.emit({ ...p.card, settled: true, approved: approve });
    await notify(s, `Access to ${p.card.project}${where}: ${approve ? "approved" : "denied"}.`);
    return undefined;
  };
  return { request, requestMany, settle };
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
        "Ask the user for access to a project: you have none until they approve (see `access` in projects_list). A card in this chat asks them to approve or deny; the answer arrives as an `[claude-ui assistant notice]`. Returns at once: do not wait for it, end your turn. If you already have access the reply says granted. A project of a Side (WSL, Docker, SSH) is named by projects_list with its `side`: pass that `side` when a name or path is on several Sides. Several projects in one card, on this computer or on Sides: `projects` (at most 20; each a name or path, or `{project, side}`); the user ticks which to approve; the reply lists each project (`granted`, `pending` or `error`).",
      shape: {
        project: z.string().min(1).max(4096).optional(),
        side: z.string().min(1).max(200).optional(),
        projects: z
          .array(z.union([z.string().min(1).max(4096), z.object({ project: z.string().min(1).max(4096), side: z.string().min(1).max(200).optional() })]))
          .min(1)
          .max(BATCH.access, `At most ${BATCH.access} projects per call: split the list.`)
          .optional(),
        reason: z.string().trim().min(1).max(2000),
      },
      permission: "allow",
      searchHint: "access privacy project permission request",
      run: (ctx, a: { project?: string; side?: string; projects?: ProjectArg[]; reason: string }) => {
        exactlyOne(a, ["project", "projects"], "Give exactly one of project or projects.");
        if (a.projects && a.side !== undefined) throw new ToolError("side goes inside each entry of projects: {project, side}.");
        return a.projects ? requests.requestMany(ctx.sessionId, { projects: a.projects, reason: a.reason }) : requests.request(ctx.sessionId, { project: a.project!, ...(a.side !== undefined && { side: a.side }), reason: a.reason });
      },
    },
  ];
};
