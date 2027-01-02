// What the Assistant sees of the Sides (WSL, Docker, SSH): their Projects and sessions, asked of each ready Side with `Sides.call`
// (docs/spec.md "Assistant: access"). The helper the cross-side tools share: a Project argument resolved over this computer and every Side,
// and the Side of a session id (ui_open).
import { basename, posix } from "node:path";
import { LOCAL_SIDE, type ListResult, type SessionListItem } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { nameOf } from "../side-kinds.ts";
import { LOOKUP_TIMEOUT_MS, sessionIdsOf } from "../sides.ts";
import type { Access } from "./access.ts";
import type { AssistantDeps } from "./deps.ts";

export type SideRef = { sideId: string; /** The Side's label: "SSH: example-host". */ side: string };
export type SideProject = SideRef & { name: string; path: string; worktrees: { name: string; path: string; branch?: string }[] };
export type SideLists = {
  projects: SideProject[];
  /** Session rows of each Side's list with their Side; Assistant sessions are dropped. */
  sessions: (SessionListItem & SideRef)[];
  /** Labels of the ready Sides that did not answer. */
  unreachable: string[];
  /** The Engines each Side has, when it says. */
  engines: Record<string, string[] | undefined>;
};
export const sideNotRunning = (label: string) => `${label} is not running: connect it with side_connect, then retry.`;
export const noAccessOn = (project: SideProject) => new ToolError(`No access to ${project.name} on ${project.side}: call request_access with side "${project.side}" and wait for the user's answer.`);

/**
 * The Project of a Side that holds `cwd`: the longest Project or worktree path of that Side (a nested Project keeps its own).
 * At one length a Project's own folder wins over a worktree, and a worktree two Projects list goes to the one without access, whatever the list order.
 */
export function sideOwner(lists: SideLists, sideId: string, cwd: string, access: Pick<Access, "sideLevelOf">): { project: SideProject; worktree?: string; dir: string } | undefined {
  const within = (dir: string, p: string) => p === dir || p.startsWith(`${dir}/`);
  let best: { project: SideProject; worktree?: string; dir: string } | undefined;
  const full = (p: SideProject) => access.sideLevelOf(sideId, p.path) === "full";
  for (const q of lists.projects) {
    if (q.sideId !== sideId) continue;
    for (const w of q.worktrees) if (within(w.path, cwd) && (!best || w.path.length > best.dir.length || (w.path.length === best.dir.length && best.worktree !== undefined && full(best.project)))) best = { project: q, worktree: w.name, dir: w.path };
    if (within(q.path, cwd) && (!best || q.path.length > best.dir.length || (q.path.length === best.dir.length && best.worktree !== undefined))) best = { project: q, dir: q.path };
  }
  return best;
}

/** A project argument resolved on this computer (`sideId` LOCAL_SIDE, no `side`) or on a Side. */
export type ProjectRef = { sideId: string; side?: string; name: string; path: string };

/** A Side session's Side; `ready` false when the Side is not running. */
export type SessionSide = SideRef & { ready: boolean };

/** The first list of a Side reads every transcript and worktree: an SSH Side needs more than 5 s. */
const LIST_TIMEOUT_MS = 20_000;
const trim = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);

export function createSideScope(deps: Pick<AssistantDeps, "sides" | "sessions" | "real" | "sideOf">) {
  let inflight: Promise<SideLists> | undefined;

  async function fetchLists(): Promise<SideLists> {
    const out: SideLists = { projects: [], sessions: [], unreachable: [], engines: {} };
    const sides = deps.sides;
    if (!sides) return out;
    const ready = sides.list().filter((s) => s.id !== LOCAL_SIDE && s.state === "ready");
    const answers = await Promise.all(ready.map(async (s) => [s, await sides.call(s.id, { type: "session.list", reqId: "" } as never, LIST_TIMEOUT_MS)] as const));
    for (const [s, r] of answers) {
      const list = r.type === "reply" ? (r.result as Partial<ListResult> | null) : undefined;
      if (!list || !Array.isArray(list.projects)) {
        out.unreachable.push(s.label);
        continue;
      }
      const ref: SideRef = { sideId: s.id, side: s.label };
      out.engines[s.id] = list.engines?.map((e) => e.engine);
      const nested = new Set(Object.keys(list.cwdSides ?? {}).map(trim));
      for (const path of list.projects) {
        if (nested.has(trim(path))) continue;
        // A Project that is itself a linked worktree lists its siblings and the main checkout too: they are not its worktrees.
        const rows = list.worktrees?.[path] ?? [];
        const linked = rows.some((w) => !w.main && trim(w.path) === trim(path));
        const worktrees = (linked ? [] : rows).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => ({ name: posix.basename(w.path), path: trim(w.path), ...(w.branch && { branch: w.branch }) }));
        out.projects.push({ ...ref, name: posix.basename(trim(path)), path: trim(path), worktrees });
      }
      // A Side that is itself a Hub answers a merged list: its Sides' sessions must not match a parent folder here.
      for (const row of list.sessions ?? []) if (typeof row?.id === "string" && typeof row.cwd === "string" && !row.assistant && !nested.has(trim(row.cwd))) out.sessions.push({ ...row, ...ref });
    }
    return out;
  }

  /** Asks one Side and turns a refusal into the tool error the Assistant reads. */
  async function ask<T>(ref: SideRef, msg: object, signal?: AbortSignal, timeoutMs = 30_000): Promise<T> {
    const r = await deps.sides!.call(ref.sideId, { ...msg, reqId: "" } as never, timeoutMs, undefined, signal);
    if (r.type === "reply") return r.result as T;
    const code = r.type === "error" ? r.code : "";
    if (code === "unknown_type") throw new ToolError(`${ref.side} runs an older Claude UI that cannot do this: update Claude UI there, then try again.`);
    if (code === "side_not_ready") throw new ToolError(notRunning(ref.side));
    if (code === "side_timeout") throw new ToolError(`${ref.side} did not answer: try again`);
    throw new ToolError(r.type === "error" ? r.message : `${ref.side} gave no answer`);
  }
  const notRunning = sideNotRunning;

  /** The error when nothing was found: the Side asked for is not running, or a Side did not answer. */
  function unknownOn(lists: SideLists, want?: SideRef | "local"): ToolError {
    if (want && want !== "local" && deps.sides?.list().find((s) => s.id === want.sideId)?.state !== "ready") return new ToolError(notRunning(want.side));
    return new ToolError(lists.unreachable.length ? `unknown project or session (${lists.unreachable.join(", ")} did not answer: try again)` : "unknown project or session");
  }

  /** Every ready Side's `session.list`, asked in parallel. One round in flight is shared by concurrent callers; nothing is cached after it settles. */
  const sideLists = (): Promise<SideLists> => (inflight ??= fetchLists().finally(() => (inflight = undefined)));

  /** A `side` argument: a Side's label or id, or "local" / this computer's label. */
  function sideArg(side: string): SideRef | "local" {
    const sides = deps.sides?.list() ?? [];
    const want = side.trim().toLowerCase();
    const hit = sides.find((s) => s.id.toLowerCase() === want || s.label.toLowerCase() === want);
    if (want === "local" || hit?.id === LOCAL_SIDE) return "local";
    if (!hit) throw new ToolError(`Unknown side ${side}: one of ${["local", ...sides.filter((s) => s.id !== LOCAL_SIDE).map((s) => s.label)].join(", ")}`);
    return { sideId: hit.id, side: hit.label };
  }

  /** The Project a `project` argument (name or path, optional `side`) names, over this computer's Projects and the Sides'. */
  async function projectRef(arg: string, side?: string, lists?: SideLists): Promise<ProjectRef> {
    const want = side === undefined ? undefined : sideArg(side);
    const canon = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
    const hits: ProjectRef[] = [];
    let l: SideLists | undefined = lists;
    if (want === undefined || want === "local") {
      for (const p of (await deps.sessions.list()).projects) if (!deps.sideOf(p) && (basename(p) === arg || canon(p) === canon(arg))) hits.push({ sideId: LOCAL_SIDE, name: basename(p), path: p });
    }
    if (want !== "local") {
      l ??= await sideLists();
      for (const p of l.projects) if ((want === undefined || want.sideId === p.sideId) && (p.name === arg || p.path === trim(arg))) hits.push({ sideId: p.sideId, side: p.side, name: p.name, path: p.path });
    }
    if (hits.length > 1) throw new ToolError(`Several projects are named ${arg}: give side and path (${hits.map((h) => `${h.side ?? "this computer"} ${h.path}`).join(", ")})`);
    if (!hits[0]) throw new ToolError(l?.unreachable.length ? `unknown project or session (${l.unreachable.join(", ")} did not answer: try again)` : "unknown project or session");
    return hits[0];
  }

  /** A `<Side id, label or name>:` prefix of a session argument: every Side it names (a name can be shared, `ssh:dev` and `wsl:dev`) and the rest (trimmed); undefined when none matches. */
  function sidePrefix(arg: string): { sides: SessionSide[]; rest: string } | undefined {
    const cands = (deps.sides?.list() ?? []).filter((s) => s.id !== LOCAL_SIDE).flatMap((s) => [s.id, s.label, nameOf(s.id)].map((p) => ({ s, p })));
    const hits = cands.filter(({ p }) => arg.length > p.length && arg[p.length] === ":" && arg.slice(0, p.length).toLowerCase() === p.toLowerCase());
    // The longest prefix wins (a name is a suffix of the id); Sides that match at that length are all named.
    const len = Math.max(0, ...hits.map(({ p }) => p.length));
    const best = hits.filter(({ p }) => p.length === len);
    if (!best.length) return undefined;
    const sides = [...new Map(best.map(({ s }) => [s.id, { sideId: s.id, side: s.label, ready: s.state === "ready" }] as const)).values()];
    return { sides, rest: arg.slice(len + 1).trim() };
  }

  /** The Side that has session `id`, read only (no claim, no contest): the hub's known owner, else each ready Side's `session.ids` in parallel. null: two or more Sides have it; undefined: none. Local ids are the caller's check. */
  async function sessionSideOf(id: string): Promise<SessionSide | null | undefined> {
    const sides = deps.sides;
    if (!sides || !id) return undefined;
    const info = (sideId: string): SessionSide => {
      const s = sides.list().find((x) => x.id === sideId);
      return { sideId, side: s?.label ?? sideId, ready: s?.state === "ready" };
    };
    const known = sides.sessionSide.get(id);
    if (known) return info(known);
    if (sides.contested.has(id)) return null;
    const ready = sides.list().filter((s) => s.id !== LOCAL_SIDE && s.state === "ready");
    const having = (await Promise.all(ready.map(async (s) => ((await sessionIdsOf((m, t) => sides.call(s.id, m, t), LOOKUP_TIMEOUT_MS)).has(id) ? s.id : undefined)))).filter((x): x is string => !!x);
    return having.length > 1 ? null : having[0] ? info(having[0]) : undefined;
  }
  return { sideLists, sideArg, projectRef, sidePrefix, sessionSideOf, ask, unknownOn };
}
export type SideScope = ReturnType<typeof createSideScope>;

// One scope per Assistant: the tools of every slice share it (and its in-flight list round).
const scopes = new WeakMap<AssistantDeps, SideScope>();
export const sideScopeOf = (deps: AssistantDeps): SideScope => {
  let s = scopes.get(deps);
  if (!s) scopes.set(deps, (s = createSideScope(deps)));
  return s;
};
