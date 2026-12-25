// Assistant tools of slice "observe" (docs/spec.md "Assistant"): what the Assistant sees of Projects, sessions, transcripts, git and usage.
// Every tool but projects_list asks `access` before it reads: a project without access is refused with the request_access hint; projects_list names them.
import { basename, posix, sep } from "node:path";
import { z } from "zod";
import { MIN_SEARCH_CHARS, type GitReadResult, type SessionListItem, type SessionReadResult } from "@claude-ui/protocol";
import { holdsPath } from "../git.ts";
import { redact } from "../plugins.ts";
import { searchTranscripts, type SearchFile } from "../content-search.ts";
import { ToolError } from "../daemon-mcp.ts";
import { MAX_DIFF, MAX_FILES, readGit, refusal, type Denied } from "../git-read.ts";
import { ORCHESTRATION_LIMITS, waitingForUser } from "../orchestration.ts";
import { PAGE, readSession } from "../session-text.ts";
import { sideScopeOf, type SideLists, type SideProject, type SideRef } from "./side-scope.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

const UNKNOWN = "unknown project or session";
const MAX_HITS = 20;
const SEARCH_TIMEOUT_MS = 20_000;
const SEARCH_PARALLEL = 4;

/** `stored`: the path as the user's list holds it (`path` follows links). */
type Proj = { name: string; path: string; stored: string; worktrees: { name: string; path: string; branch?: string }[] };
/** `dir`: the folder access is asked about: the linked worktree, else the Project (never a subfolder). */
type Scope = { project: Proj; worktree?: string; dir: string };

export const observeTools: AssistantToolSet = (deps, access) => {
  const norm = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  const within = (dir: string, p: string) => p === dir || p.startsWith(dir + sep) || p.startsWith(`${dir}/`);

  /** The Projects of this daemon with their linked worktrees (`projects`: those the Assistant may know), and the session list they came with. */
  async function model() {
    const list = await deps.list();
    const levels = new Map<string, string>();
    const levelOf = (cwd: string) => levels.get(cwd) ?? (levels.set(cwd, access.levelOf(cwd)), levels.get(cwd)!);
    // Every Project, ones without access too: a session of a no-access Project nested in a Full one must match its own Project, not the parent.
    const all: Proj[] = list.projects.map((path) => ({
      name: basename(path),
      path: norm(path),
      stored: path,
      worktrees: (list.worktrees?.[path] ?? []).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => ({ name: basename(w.path), path: norm(w.path), ...(w.branch && { branch: w.branch }) })),
    }));
    /** The Project (and linked worktree) a folder belongs to: the longest match. */
    const scopeOf = (cwd: string): Scope | undefined => {
      const c = norm(cwd);
      let best: (Scope & { len: number }) | undefined;
      for (const project of all) {
        for (const w of project.worktrees) if (within(w.path, c) && (!best || w.path.length > best.len)) best = { project, worktree: w.name, dir: w.path, len: w.path.length };
        if (within(project.path, c) && (!best || project.path.length > best.len)) best = { project, dir: project.path, len: project.path.length };
      }
      return best;
    };
    return { list, projects: all, scopeOf, levelOf };
  }
  type Model = Awaited<ReturnType<typeof model>>;

  /** The Project a `project` argument names: by name or path (a worktree path too). */
  function projectOf(m: Model, arg: string): Scope {
    const asPath = arg.startsWith("/") || /^[A-Za-z]:[\\/]/.test(arg);
    const byName = asPath ? [] : m.projects.filter((p) => p.name === arg);
    if (byName.length > 1) throw new ToolError(`Several projects are named ${arg}: give the path (${byName.map((p) => p.path).join(", ")})`);
    const scope: Scope | undefined = byName[0] ? { project: byName[0], dir: byName[0].path } : asPath ? m.scopeOf(arg) : undefined;
    if (!scope) throw new ToolError(UNKNOWN);
    return scope;
  }

  /**
   * The Project of a Side that holds `cwd`: the longest Project or worktree path of that Side (a nested Project keeps its own).
   * At one length a Project's own folder wins over a worktree, and a worktree two Projects list goes to the one without access, whatever the list order.
   */
  const sideOwner = (lists: SideLists, sideId: string, cwd: string): { project: SideProject; worktree?: string; dir: string } | undefined => {
    let best: { project: SideProject; worktree?: string; dir: string } | undefined;
    const full = (p: SideProject) => access.sideLevelOf(sideId, p.path) === "full";
    for (const q of lists.projects) {
      if (q.sideId !== sideId) continue;
      for (const w of q.worktrees) if (within(w.path, cwd) && (!best || w.path.length > best.dir.length || (w.path.length === best.dir.length && best.worktree !== undefined && full(best.project)))) best = { project: q, worktree: w.name, dir: w.path };
      if (within(q.path, cwd) && (!best || q.path.length > best.dir.length || (q.path.length === best.dir.length && best.worktree !== undefined))) best = { project: q, dir: q.path };
    }
    return best;
  };

  /** The Project a `project` argument names, on this computer or (with `side`, or when no local Project matches) on a Side. */
  async function targetOf(arg: string, side: string | undefined): Promise<{ local: Scope; model: Model; side?: undefined } | { local?: undefined; side: SideProject; worktree?: string; dir: string; cwd: string; lists: SideLists }> {
    const sc = sideScopeOf(deps);
    const want = side === undefined ? undefined : sc.sideArg(side);
    const asPath = arg.startsWith("/") || /^[A-Za-z]:[\\/]/.test(arg);
    let local: Scope | undefined;
    let m: Model | undefined;
    if (want === undefined || want === "local") {
      try {
        local = projectOf((m = await model()), arg);
      } catch (e) {
        if (want === "local" || !(e instanceof ToolError) || e.message !== UNKNOWN) throw e;
      }
    }
    // A path names one folder: this computer wins. A name can be on this computer and on Sides: the same rule as request_access.
    if (local && (want === "local" || asPath)) return { local, model: m! };
    const lists = await sc.sideLists();
    const hits = new Map<string, { project: SideProject; worktree?: string; dir: string; cwd: string }>();
    // A Side's paths are POSIX: `..` is resolved before the owner and the access are asked.
    const path = posix.normalize(arg).replace(/(?<=.)\/+$/, "");
    for (const sideId of new Set(lists.projects.map((q) => q.sideId))) {
      if (want && want !== "local" && want.sideId !== sideId) continue;
      const found = asPath ? sideOwner(lists, sideId, path) : undefined;
      if (found) hits.set(`${sideId}\0${found.project.path}`, { ...found, cwd: path });
      if (!asPath) for (const q of lists.projects) if (q.sideId === sideId && q.name === arg) hits.set(`${sideId}\0${q.path}`, { project: q, dir: q.path, cwd: q.path });
    }
    if (local && hits.size) throw new ToolError(`Several projects are named ${arg}: give side and path (this computer ${local.project.path}, ${[...hits.values()].map((h) => `${h.project.side} ${h.project.path}`).join(", ")})`);
    if (local) return { local, model: m! };
    const all = [...hits.values()];
    if (all.length > 1) throw new ToolError(`Several projects are named ${arg}: give side and path (${all.map((h) => `${h.project.side} ${h.project.path}`).join(", ")})`);
    if (!all[0]) throw sc.unknownOn(lists, want);
    const { project, worktree, dir, cwd } = all[0];
    if (access.sideLevelOf(project.sideId, project.path) !== "full") throw noAccessOn(project);
    return { side: project, dir, cwd, lists, ...(worktree && { worktree }) };
  }

  /** `git_status` / `git_diff` of `project` (name or path) or `path` (inside a Project or its worktree) on this computer or a Side; needs access. */
  async function gitText(a: { project?: string; path?: string; side?: string }, what: { what: "status" | "diff"; file?: string; staged?: boolean }, signal?: AbortSignal) {
    if ((a.project === undefined) === (a.path === undefined)) throw new ToolError("Give one of project or path.");
    const t = await targetOf((a.project ?? a.path)!, a.side);
    let read: GitReadResult["read"];
    if (t.local) {
      const { dir, project } = t.local;
      access.need(dir, project.name);
      const cwd = a.path !== undefined ? norm(a.path) : dir;
      // The stored list, not `session.list`: that leaves out a Project whose folder is gone.
      const denied: Denied[] = deps.projects.list([]).filter((p) => !deps.sideOf(p) && !access.storedHasAccess(p)).map((path) => ({ path, ...(deps.allowed(path) && { name: basename(path) }), ...(t.model.levelOf(path) === "full" && { alias: true }) }));
      for (const p of t.model.projects) if (!deps.sideOf(p.stored) && t.model.levelOf(p.stored) !== "full" && !access.storedHasAccess(p.stored)) denied.push(...p.worktrees.map((w) => ({ path: w.path })));
      read = await readGit(cwd, { ...what, within: dir, denied }, (p) => !!deps.allowed(p)).catch((e: Error) => {
        throw new ToolError(e.message);
      });
    } else {
      const { side, dir, cwd, lists } = t;
      const denied: Denied[] = lists.projects.filter((p) => p.sideId === side.sideId && access.sideLevelOf(side.sideId, p.path) !== "full").flatMap((p) => [{ path: p.path, name: p.name }, ...p.worktrees.map((w) => ({ path: w.path }))]);
      // The Side decides with its repository and its stored Projects; a Project below the folder needs no question.
      const known = denied.find((d) => d.name && holdsPath(cwd, d.path));
      if (known) throw new ToolError(refusal(known));
      ({ read } = await sideScopeOf(deps).ask<GitReadResult>(side, { type: "git.read", ...what, cwd, within: dir, denied: denied.map((d) => d.path), granted: access.grantedOn(side.sideId) }, signal));
    }
    if (!read) throw new ToolError("Not a git repository.");
    return { ...read, ...(t.side && { side: t.side.side }) };
  }

  const noAccessOn = (project: SideProject) => new ToolError(`No access to ${project.name} on ${project.side}: call request_access with side "${project.side}" and wait for the user's answer.`);

  /**
   * A session of a visible Project the Assistant may read, on this computer or a Side; Assistant sessions and Asides look unknown.
   * This computer wins for an id it knows; a Side is asked only when this computer does not have it, or `side` names it.
   */
  async function sessionTarget(m: Model, sessionId: string, side: string | undefined): Promise<{ ref?: undefined } | { ref: SideRef; row: SessionListItem }> {
    const sc = sideScopeOf(deps);
    const want = side === undefined ? undefined : sc.sideArg(side);
    let localError: unknown;
    if (want === undefined || want === "local") {
      const link = deps.links.get(sessionId);
      if (link?.assistant || link?.ownerId) throw new ToolError(UNKNOWN);
      // An OpenCode id is asked of this computer's OpenCode, which may be down.
      const loc = await deps.locate(sessionId).catch((e: unknown) => ((localError = e), undefined));
      if (loc) {
        const scope = m.scopeOf(loc.cwd);
        if (!scope) throw new ToolError(UNKNOWN);
        access.need(scope.dir, scope.project.name);
        return {};
      }
      if (want === "local" || !deps.sides) throw localError ?? new ToolError(UNKNOWN);
    }
    const lists = await sc.sideLists();
    const rows = lists.sessions.filter((s) => s.id === sessionId && (!want || s.sideId === want.sideId));
    if (rows.length > 1) throw new ToolError(`Several Sides have session ${sessionId}: give side (${rows.map((r) => r.side).join(", ")})`);
    const row = rows[0];
    if (!row) throw localError ?? sc.unknownOn(lists, want);
    const owner = sideOwner(lists, row.sideId, row.cwd)?.project;
    if (!owner) throw new ToolError(UNKNOWN);
    if (access.sideLevelOf(row.sideId, owner.path) !== "full") throw noAccessOn(owner);
    return { ref: { sideId: row.sideId, side: row.side }, row };
  }

  const liveOf = async (id: string) => {
    const s = deps.sessions.get(id) ?? (await deps.find(id, true));
    if (!s) throw new ToolError("The session transcript is gone.");
    return s;
  };

  const stalled = (id: string, state: string, now = Date.now()) => {
    const minutes = ORCHESTRATION_LIMITS.stallMinutes;
    const s = deps.sessions.get(id);
    return state === "running" && !!s?.live() && minutes > 0 && now - s.activity().at >= minutes * 60_000;
  };
  /** Sessions the Assistant may list: not its own kind, not an Aside, inside a Project it has access to. */
  const visible = (m: Model, s: SessionListItem) => {
    const link = deps.links.get(s.id);
    if (s.assistant || link?.assistant || link?.ownerId) return undefined;
    const scope = m.scopeOf(s.cwd);
    return scope && m.levelOf(scope.project.path) === "full" ? scope : undefined;
  };

  const tools: AssistantTool[] = [
    {
      name: "projects_list",
      description: "List the user's Projects (folders they added) of this computer and of its connected Sides (WSL, Docker, SSH: `side` names the Side), each with `access` true or false; `unreachable` names Sides that did not answer. A project you have access to shows its linked worktrees and how many sessions run, wait for the user or are idle; any other shows its name and path only: call request_access before you use it.",
      shape: {},
      permission: "allow",
      run: async () => {
        const m = await model();
        const count = new Map<string, { running: number; needsInput: number; idle: number; error?: number }>();
        for (const s of m.list.sessions) {
          const scope = visible(m, s);
          if (!scope) continue;
          const c = count.get(scope.project.path) ?? { running: 0, needsInput: 0, idle: 0 };
          if (s.state === "running") c.running++;
          else if (s.state === "needs_input") c.needsInput++;
          else if (s.state === "error") c.error = (c.error ?? 0) + 1;
          else c.idle++;
          count.set(scope.project.path, c);
        }
        const lists = await sideScopeOf(deps).sideLists();
        const local = m.projects.map((p) => {
          if (m.levelOf(p.path) !== "full") return { project: p.name, path: p.path, access: false };
          const sessions = count.get(p.path) ?? { running: 0, needsInput: 0, idle: 0 };
          return { project: p.name, path: p.path, access: true, worktrees: p.worktrees, sessions };
        });
        const onSide = lists.projects.map((p) => {
          if (access.sideLevelOf(p.sideId, p.path) !== "full") return { project: p.name, path: p.path, side: p.side, access: false };
          // A session belongs to the longest Project or worktree of its Side that holds its cwd (a nested Project keeps its own).
          const sessions = { running: 0, needsInput: 0, idle: 0, error: 0 };
          for (const s of lists.sessions) {
            if (s.sideId !== p.sideId) continue;
            const owner = sideOwner(lists, p.sideId, s.cwd)?.project;
            if (owner !== p) continue;
            if (s.state === "running") sessions.running++;
            else if (s.state === "needs_input") sessions.needsInput++;
            else if (s.state === "error") sessions.error++;
            else sessions.idle++;
          }
          return { project: p.name, path: p.path, side: p.side, access: true, worktrees: p.worktrees, sessions: { running: sessions.running, needsInput: sessions.needsInput, idle: sessions.idle, ...(sessions.error && { error: sessions.error }) } };
        });
        return { projects: [...local, ...onSide], ...(lists.unreachable.length && { unreachable: lists.unreachable }) };
      },
    },
    {
      name: "sessions_list",
      description:
        "List sessions of the user's Projects of this computer and of its connected Sides (WSL, Docker, SSH), newest first (your own and Aside sessions are left out). `project` (name or path) limits it to one project; `side` (a Side label from projects_list, or \"local\") to one Side and tells apart projects of one name. A session of a Side shows `side`. `needsLook`: waiting_for_user (a permission request or question only the user answers), error, or stalled (running and silent for a long time; this computer only). `unreachable` names Sides that did not answer. Only projects you have access to are listed.",
      shape: {
        project: z.string().min(1).max(500).optional(),
        side: z.string().min(1).max(200).optional(),
        state: z.enum(["running", "needs_input", "idle", "error"]).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      permission: "allow",
      alwaysLoad: true,
      run: async (ctx, a: { project?: string; side?: string; state?: string; limit?: number }) => {
        const sc = sideScopeOf(deps);
        const want = a.side === undefined ? undefined : sc.sideArg(a.side);
        const t = a.project === undefined ? undefined : await targetOf(a.project, a.side);
        if (t?.local) access.need(t.local.dir, t.local.project.name);
        const useLocal = t ? !!t.local : want === undefined || want === "local";
        const useSide = t ? !!t.side : want !== "local";
        type Row = { s: SessionListItem; project: string; worktree?: string; side?: string; at: number };
        const rows: Row[] = [];
        if (useLocal) {
          const m = await model();
          const only = t?.local?.project.path;
          for (const s of m.list.sessions) {
            const scope = visible(m, s);
            if (scope && (only === undefined || scope.project.path === only) && (a.state === undefined || s.state === a.state)) rows.push({ s, project: scope.project.name, ...(scope.worktree && { worktree: scope.worktree }), at: s.lastActivity });
          }
        }
        let unreachable: string[] = [];
        if (useSide) {
          const lists = await sc.sideLists();
          unreachable = want && want !== "local" ? lists.unreachable.filter((l) => l === want.side) : lists.unreachable;
          let added = false;
          for (const s of lists.sessions) {
            if ((want && want !== "local" && s.sideId !== want.sideId) || (t?.side && s.sideId !== t.side.sideId) || (a.state !== undefined && s.state !== a.state)) continue;
            const owner = sideOwner(lists, s.sideId, s.cwd);
            if (!owner || (t?.side && owner.project.path !== t.side.path) || access.sideLevelOf(s.sideId, owner.project.path) !== "full") continue;
            rows.push({ s, project: owner.project.name, ...(owner.worktree && { worktree: owner.worktree }), side: s.side, at: s.lastActivity });
            added = true;
          }
          if (added) rows.sort((x, y) => y.at - x.at);
        }
        const limit = a.limit ?? 50;
        const now = Date.now();
        const sessions = rows.slice(0, limit).map(({ s, project, worktree, side }) => {
          const needsLook = s.state === "needs_input" ? "waiting_for_user" : s.state === "error" ? "error" : !side && stalled(s.id, s.state, now) ? "stalled" : undefined;
          return {
            sessionId: s.id,
            title: s.title,
            project,
            ...(side && { side }),
            ...(worktree && { worktree }),
            state: s.state,
            ...(needsLook && { needsLook }),
            lastActivity: new Date(s.lastActivity).toISOString(),
            engine: s.engine ?? "claude",
            model: s.model,
            live: s.live !== false,
            watched: !side && s.watchedBy === ctx.sessionId,
            ...(s.origin && { origin: s.origin }),
          };
        });
        return { sessions, ...(rows.length > limit && { truncated: true }), ...(unreachable.length && { unreachable }) };
      },
    },
    {
      name: "session_read",
      description: `Read a session of a project you have access to. mode tail (default): its last lastN timeline entries as text, newest last (a long reply is cut: the entry names the call that reads the rest). part (a reply id) + offset: that reply, ${PAGE} characters per page (nextOffset). mode summary: title, state, first prompt, last reply, todos, turns, cost. The session can be of this computer or of a connected Side; \`side\` (a Side label, or "local") tells apart sessions of one id.`,
      shape: {
        sessionId: z.string().min(1).max(100),
        side: z.string().min(1).max(200).optional(),
        mode: z.enum(["tail", "summary"]).optional(),
        lastN: z.number().int().min(1).max(200).optional(),
        part: z.string().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      },
      permission: "allow",
      alwaysLoad: true,
      run: async (ctx, a: { sessionId: string; side?: string; mode?: "tail" | "summary"; lastN?: number; part?: string; offset?: number }) => {
        const m = await model();
        const t = await sessionTarget(m, a.sessionId, a.side);
        const read = { mode: a.mode, lastN: a.lastN, part: a.part, offset: a.offset };
        const result = t.ref ? await sideScopeOf(deps).ask<SessionReadResult>(t.ref, { type: "session.read", sessionId: a.sessionId, ...read }, ctx.signal) : readSession(await liveOf(a.sessionId), read);
        const title = a.mode === "summary" && a.part === undefined ? (t.ref ? t.row.title : m.list.sessions.find((x) => x.id === a.sessionId)?.title) : undefined;
        return { ...(title && { title }), ...result, ...(t.ref && { side: t.ref.side }) };
      },
    },
    {
      name: "transcripts_search",
      description: `Search prompts and replies of past sessions of projects you have access to, on this computer and its connected Sides (case-insensitive text, at least ${MIN_SEARCH_CHARS} characters): up to ${MAX_HITS} sessions with one snippet each (\`side\` names the Side of a hit). \`project\` limits it to one project; \`side\` (a Side label, or "local") to one Side and tells apart projects of one name. \`unreachable\` names Sides that did not answer.`,
      shape: { query: z.string().trim().min(MIN_SEARCH_CHARS).max(200), project: z.string().min(1).max(500).optional(), side: z.string().min(1).max(200).optional() },
      permission: "allow",
      run: async (ctx, a: { query: string; project?: string; side?: string }) => {
        const sc = sideScopeOf(deps);
        const want = a.side === undefined ? undefined : sc.sideArg(a.side);
        const t = a.project === undefined ? undefined : await targetOf(a.project, a.side);
        if (t?.local) access.need(t.local.dir, t.local.project.name);
        const useLocal = t ? !!t.local : want === undefined || want === "local";
        const useSide = t ? !!t.side : want !== "local";
        const hits: { sessionId: string; title: string; snippet: string; side?: string; at: number }[] = [];
        let stopped: string | undefined;
        if (useLocal) {
          const m = await model();
          const only = t?.local?.project.path;
          const files: (SearchFile & { lastModified: number })[] = [];
          for (const x of await deps.transcripts()) {
            const link = deps.links.get(x.sessionId);
            if (!x.cwd || link?.assistant || link?.ownerId) continue;
            const scope = m.scopeOf(x.cwd);
            if (!scope || m.levelOf(scope.dir) !== "full" || (only !== undefined && scope.project.path !== only)) continue;
            files.push({ sessionId: x.sessionId, cwd: x.cwd, title: redact(x.summary), file: deps.transcriptFileOf(x.sessionId, x.cwd), lastModified: x.lastModified });
          }
          files.sort((x, y) => y.lastModified - x.lastModified);
          const modified = new Map(files.map((f) => [f.sessionId, f.lastModified]));
          const done = await searchTranscripts(files, a.query, (r) => r.hits[0] && hits.push({ sessionId: r.sessionId, title: r.title, snippet: r.hits[0].snippet, at: modified.get(r.sessionId) ?? 0 }), { signal: ctx.signal ?? new AbortController().signal, limits: { sessions: MAX_HITS } });
          if (done.stopped) stopped = done.stopped;
        }
        const unreachable = new Set<string>();
        const found: { sessionId: string; title: string; snippet: string; side: string; at: number }[] = [];
        if (useSide && deps.sides) {
          const sides = deps.sides;
          const lists = await sc.sideLists();
          for (const l of want && want !== "local" ? lists.unreachable.filter((x) => x === want.side) : lists.unreachable) unreachable.add(l);
          // Only Projects with access are asked, folder by folder (the Project and its worktrees): the Side's search takes an exact folder, so no other Project's transcript is ever read.
          const targets = lists.projects.filter((p) => (t?.side ? p.sideId === t.side.sideId && p.path === t.side.path : !want || want === "local" || p.sideId === want.sideId) && access.sideLevelOf(p.sideId, p.path) === "full");
          // Folders: the Project, its worktrees and each distinct cwd of its sessions (a subfolder): exact folders, never another Project's.
          const jobs = targets.flatMap((p) => {
            const dirs = new Set([p.path, ...p.worktrees.map((w) => w.path), ...lists.sessions.filter((x) => x.sideId === p.sideId && sideOwner(lists, p.sideId, x.cwd)?.project === p).map((x) => x.cwd)]);
            return [...dirs].map((cwd) => ({ p, cwd }));
          });
          const seenIds = new Set<string>();
          const at = new Map(lists.sessions.map((x) => [`${x.sideId}\0${x.id}`, x.lastActivity]));
          let next = 0;
          const worker = async () => {
            while (next < jobs.length && found.length < MAX_HITS && !ctx.signal?.aborted) {
              const { p, cwd } = jobs[next++]!;
              const r = await sides.call(p.sideId, { type: "sessions.search", query: a.query, cwd, reqId: "" } as never, SEARCH_TIMEOUT_MS, (m) => {
                if (m.type !== "sessions.search.result") return;
                const h = m.hits[0];
                // A session of a nested Project (or one the Side lists elsewhere) is not this Project's.
                if (h && sideOwner(lists, p.sideId, m.cwd)?.project === p && !seenIds.has(`${p.sideId}\0${m.sessionId}`)) (seenIds.add(`${p.sideId}\0${m.sessionId}`), found.push({ sessionId: m.sessionId, title: redact(m.title), snippet: h.snippet, side: p.side, at: at.get(`${p.sideId}\0${m.sessionId}`) ?? 0 }));
              }, ctx.signal);
              if (r.type === "error" && (r.code === "side_not_ready" || r.code === "side_timeout")) unreachable.add(p.side);
            }
          };
          await Promise.all(Array.from({ length: Math.min(SEARCH_PARALLEL, jobs.length) }, worker));
          if (next < jobs.length && !ctx.signal?.aborted) stopped ??= "sessions"; // folders left unasked
        }
        // This computer and the Sides together, newest first.
        const all = [...hits, ...found].sort((x, y) => y.at - x.at);
        if (all.length > MAX_HITS) stopped ??= "sessions";
        return { hits: all.slice(0, MAX_HITS).map(({ at: _at, ...h }) => h), ...(stopped && { stopped }), ...(unreachable.size && { unreachable: [...unreachable] }) };
      },
    },
    {
      name: "git_status",
      description: `Branch, commits ahead and behind the upstream, and changed files (status modified, added, deleted, renamed or untracked; at most ${MAX_FILES}) of a project of this computer or of a connected Side that you have access to, or one of its worktrees. Give \`project\` (name or path) or \`path\`; \`side\` (a Side label, or "local") tells apart projects of one name. A project that is a subfolder of a repository shows its own folder. Refused when the same repository also holds a project without access.`,
      shape: { project: z.string().min(1).max(500).optional(), path: z.string().min(1).max(4096).optional(), side: z.string().min(1).max(200).optional() },
      permission: "allow",
      run: async (ctx, a: { project?: string; path?: string; side?: string }) => gitText(a, { what: "status" }, ctx.signal),
    },
    {
      name: "git_diff",
      description: `The diff text of a project or worktree of this computer or of a connected Side (\`side\` as in git_status) that you have access to: staged and unstaged changes of tracked files against HEAD (\`staged\`: only the staged ones); \`file\`: one file, relative to the repository top. Cut at ${MAX_DIFF} characters (\`truncated\`). Untracked files are in git_status only. Refused like git_status.`,
      shape: { project: z.string().min(1).max(500).optional(), path: z.string().min(1).max(4096).optional(), side: z.string().min(1).max(200).optional(), file: z.string().min(1).max(4096).optional(), staged: z.boolean().optional() },
      permission: "allow",
      run: async (ctx, a: { project?: string; path?: string; side?: string; file?: string; staged?: boolean }) => gitText(a, { what: "diff", file: a.file, staged: a.staged }, ctx.signal),
    },
    {
      name: "usage",
      description: "Plan usage of your Claude account (windows with percent and reset time). With `sessionId` (a session of a project you have access to, on this computer or a connected Side; `side` as in session_read): that session's summed turn cost and tokens.",
      shape: { sessionId: z.string().min(1).max(100).optional(), side: z.string().min(1).max(200).optional() },
      permission: "allow",
      run: async (ctx, a: { sessionId?: string; side?: string }) => {
        const plan = deps.plans(deps.assistantDir).current() ?? null;
        if (a.sessionId === undefined) return { plan };
        const t = await sessionTarget(await model(), a.sessionId, a.side);
        const session = t.ref ? await sideScopeOf(deps).ask<SessionReadResult>(t.ref, { type: "session.read", sessionId: a.sessionId, mode: "usage" }, ctx.signal) : readSession(await liveOf(a.sessionId), { mode: "usage" });
        return { plan, session, ...(t.ref && { side: t.ref.side }) };
      },
    },
  ];
  return tools;
};
