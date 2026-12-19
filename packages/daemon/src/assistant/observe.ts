// Assistant tools of slice "observe" (docs/spec.md "Assistant"): what the Assistant sees of Projects, sessions, transcripts, git and usage.
// Every tool but projects_list asks `access` before it reads: a project without access is refused with the request_access hint; projects_list names them.
import { basename, sep } from "node:path";
import { z } from "zod";
import { MIN_SEARCH_CHARS, type Part, type SessionListItem } from "@claude-ui/protocol";
import { redact } from "../plugins.ts";
import { searchTranscripts, type SearchFile } from "../content-search.ts";
import { ToolError } from "../daemon-mcp.ts";
import { gitAheadBehind, gitDiff, gitPatch, gitStatus, pinScope } from "../git.ts";
import { ORCHESTRATION_LIMITS, waitingForUser } from "../orchestration.ts";
import { MAX_READ, PAGE, cut, partText, replay } from "../session-text.ts";
import { sideScopeOf } from "./side-scope.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

const UNKNOWN = "unknown project or session";
const FIRST_PROMPT = 500;
const LAST_RESULT = 1500;
const MAX_FILES = 300;
const MAX_DIFF = 20_000;
const MAX_HITS = 20;
const READ_TOOL = "session_read";

type Proj = { name: string; path: string; worktrees: { name: string; path: string; branch?: string }[] };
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

  /** The folder a git tool works in: `project` (name or path) or `path` (inside a Project or its worktree); needs access. */
  async function gitDir(a: { project?: string; path?: string }) {
    if ((a.project === undefined) === (a.path === undefined)) throw new ToolError("Give one of project or path.");
    const m = await model();
    const scope = projectOf(m, (a.project ?? a.path)!);
    access.need(scope.dir, scope.project.name);
    return a.path !== undefined ? norm(a.path) : scope.dir;
  }

  /** A session of a visible Project the Assistant may read at `needed`; Assistant sessions and Asides look unknown. */
  async function sessionOf(m: Model, sessionId: string) {
    const link = deps.links.get(sessionId);
    const loc = link?.assistant || link?.ownerId ? undefined : await deps.locate(sessionId);
    const scope = loc && m.scopeOf(loc.cwd);
    if (!loc || !scope) throw new ToolError(UNKNOWN);
    access.need(scope.dir, scope.project.name);
    return { scope, cwd: loc.cwd };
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
            const owner = lists.projects.filter((q) => q.sideId === p.sideId).flatMap((q) => [q.path, ...q.worktrees.map((w) => w.path)].filter((d) => within(d, s.cwd)).map((d) => ({ q, len: d.length }))).sort((x, y) => y.len - x.len)[0]?.q;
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
        "List sessions of the user's Projects, newest first (your own and Aside sessions are left out). `needsLook`: waiting_for_user (a permission request or question only the user answers), error, or stalled (running and silent for a long time). Only projects you have access to are listed.",
      shape: {
        project: z.string().min(1).max(500).optional(),
        state: z.enum(["running", "needs_input", "idle", "error"]).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      permission: "allow",
      alwaysLoad: true,
      run: async (ctx, a: { project?: string; state?: string; limit?: number }) => {
        const m = await model();
        let only: string | undefined;
        if (a.project !== undefined) {
          const scope = projectOf(m, a.project);
          access.need(scope.dir, scope.project.name);
          only = scope.project.path;
        }
        const rows = m.list.sessions.flatMap((s) => {
          const scope = visible(m, s);
          return scope && (only === undefined || scope.project.path === only) && (a.state === undefined || s.state === a.state) ? [{ s, scope }] : [];
        });
        const limit = a.limit ?? 50;
        const now = Date.now();
        const sessions = rows.slice(0, limit).map(({ s, scope }) => {
          const needsLook = s.state === "needs_input" ? "waiting_for_user" : s.state === "error" ? "error" : stalled(s.id, s.state, now) ? "stalled" : undefined;
          return {
            sessionId: s.id,
            title: s.title,
            project: scope.project.name,
            ...(scope.worktree && { worktree: scope.worktree }),
            state: s.state,
            ...(needsLook && { needsLook }),
            lastActivity: new Date(s.lastActivity).toISOString(),
            engine: s.engine ?? "claude",
            model: s.model,
            live: s.live !== false,
            watched: s.watchedBy === ctx.sessionId,
            ...(s.origin && { origin: s.origin }),
          };
        });
        return { sessions, ...(rows.length > limit && { truncated: true }) };
      },
    },
    {
      name: "session_read",
      description: `Read a session of a project you have access to. mode tail (default): its last lastN timeline entries as text, newest last (a long reply is cut: the entry names the call that reads the rest). part (a reply id) + offset: that reply, ${PAGE} characters per page (nextOffset). mode summary: title, state, first prompt, last reply, todos, turns, cost.`,
      shape: {
        sessionId: z.string().min(1).max(100),
        mode: z.enum(["tail", "summary"]).optional(),
        lastN: z.number().int().min(1).max(200).optional(),
        part: z.string().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      },
      permission: "allow",
      alwaysLoad: true,
      run: async (_ctx, a: { sessionId: string; mode?: "tail" | "summary"; lastN?: number; part?: string; offset?: number }) => {
        const m = await model();
        await sessionOf(m, a.sessionId);
        const s = await liveOf(a.sessionId);
        const state = s.info().state;
        const parts = replay(s, true);
        if (a.part !== undefined) {
          const p = parts.get(a.part);
          if (p?.type !== "assistant_text") throw new ToolError(`Session ${a.sessionId} has no reply part ${a.part}. session_read lists replies.`);
          const o = a.offset ?? 0;
          return { sessionId: a.sessionId, state, part: a.part, text: p.text.slice(o, o + PAGE), offset: o, total: p.text.length, ...(o + PAGE < p.text.length && { nextOffset: o + PAGE }) };
        }
        const all = [...parts.values()];
        const lastOf = <T extends Part["type"]>(type: T) => all.filter((p): p is Extract<Part, { type: T }> => p.type === type).at(-1);
        if (a.mode === "summary") {
          const first = all.find((p): p is Extract<Part, { type: "user_text" }> => p.type === "user_text");
          const last = lastOf("assistant_text");
          const results = all.filter((p): p is Extract<Part, { type: "turn_result" }> => p.type === "turn_result");
          const todos = lastOf("todo_update");
          const title = m.list.sessions.find((x) => x.id === a.sessionId)?.title;
          return {
            ...(title && { title }),
            state,
            firstPrompt: cut(first?.text ?? "", FIRST_PROMPT),
            lastResult: cut(last?.text ?? "", LAST_RESULT, last && `read them: ${READ_TOOL} ${JSON.stringify({ sessionId: a.sessionId, part: last.id, offset: LAST_RESULT })}`),
            todos: (todos?.items ?? []).map((t) => ({ content: cut(t.content, 200), status: t.status })),
            turns: results.length + all.filter((p) => p.type === "turn_interrupted").length,
            costUsd: Math.round(results.reduce((n, p) => n + (p.costUsd ?? 0), 0) * 1e6) / 1e6,
          };
        }
        const lines = all.flatMap((p) => partText(p, a.sessionId, READ_TOOL)).slice(-(a.lastN ?? 20));
        // Newest last; the oldest lines go first when the total is too long.
        let total = 0;
        const kept: string[] = [];
        for (const l of lines.reverse()) {
          if ((total += l.length) > MAX_READ) break;
          kept.unshift(l);
        }
        return { sessionId: a.sessionId, state, entries: kept };
      },
    },
    {
      name: "transcripts_search",
      description: `Search prompts and replies of past sessions of projects you have access to (case-insensitive text, at least ${MIN_SEARCH_CHARS} characters): up to ${MAX_HITS} sessions with one snippet each. \`project\` limits it to one project.`,
      shape: { query: z.string().trim().min(MIN_SEARCH_CHARS).max(200), project: z.string().min(1).max(500).optional() },
      permission: "allow",
      run: async (ctx, a: { query: string; project?: string }) => {
        const m = await model();
        let only: string | undefined;
        if (a.project !== undefined) {
          const scope = projectOf(m, a.project);
          access.need(scope.dir, scope.project.name);
          only = scope.project.path;
        }
        const files: (SearchFile & { lastModified: number })[] = [];
        for (const t of await deps.transcripts()) {
          const link = deps.links.get(t.sessionId);
          if (!t.cwd || link?.assistant || link?.ownerId) continue;
          const scope = m.scopeOf(t.cwd);
          if (!scope || m.levelOf(scope.dir) !== "full" || (only !== undefined && scope.project.path !== only)) continue;
          files.push({ sessionId: t.sessionId, cwd: t.cwd, title: redact(t.summary), file: deps.transcriptFileOf(t.sessionId, t.cwd), lastModified: t.lastModified });
        }
        files.sort((x, y) => y.lastModified - x.lastModified);
        const hits: { sessionId: string; title: string; snippet: string }[] = [];
        const done = await searchTranscripts(files, a.query, (r) => r.hits[0] && hits.push({ sessionId: r.sessionId, title: r.title, snippet: r.hits[0].snippet }), { signal: ctx.signal ?? new AbortController().signal, limits: { sessions: MAX_HITS } });
        return { hits, ...(done.stopped && done.stopped !== "sessions" && { stopped: done.stopped }) };
      },
    },
    {
      name: "git_status",
      description: "Branch, commits ahead and behind the upstream, and changed files (status modified, added, deleted, renamed or untracked; at most 300) of a project you have access to or one of its worktrees. Give `project` (name or path) or `path`.",
      shape: { project: z.string().min(1).max(500).optional(), path: z.string().min(1).max(4096).optional() },
      permission: "allow",
      run: async (_ctx, a: { project?: string; path?: string }) => {
        const dir = await gitDir(a);
        const inside = (p: string) => !!deps.allowed(p);
        const [st, ab, diff] = await Promise.all([gitStatus(dir, { allowed: inside }), gitAheadBehind(dir, inside), pinScope(() => gitDiff(dir, { base: "head", allowed: inside }))]);
        if (!st || !diff) throw new ToolError("Not a git repository.");
        const word = { A: "added", D: "deleted", M: "modified", R: "renamed" } as const;
        const files = diff.files.slice(0, MAX_FILES).map((f) => ({ path: f.path, status: f.untracked ? "untracked" : word[f.status] }));
        return { branch: st.branch, ahead: ab?.ahead ?? 0, behind: ab?.behind ?? 0, files, ...((diff.files.length > MAX_FILES || diff.truncated) && { truncated: true }) };
      },
    },
    {
      name: "git_diff",
      description: `The diff text of a project or worktree you have access to: staged and unstaged changes of tracked files against HEAD (\`staged\`: only the staged ones); \`file\`: one file, relative to the repository top. Cut at ${MAX_DIFF} characters (\`truncated\`). Untracked files are in git_status only.`,
      shape: { project: z.string().min(1).max(500).optional(), path: z.string().min(1).max(4096).optional(), file: z.string().min(1).max(4096).optional(), staged: z.boolean().optional() },
      permission: "allow",
      run: async (_ctx, a: { project?: string; path?: string; file?: string; staged?: boolean }) => {
        const dir = await gitDir(a);
        const r = await gitPatch(dir, { allowed: (p) => !!deps.allowed(p), path: a.file, staged: a.staged, max: MAX_DIFF }).catch((e: Error) => {
          throw new ToolError(e.message);
        });
        if (!r) throw new ToolError("Not a git repository.");
        return { diff: r.patch, ...(r.truncated && { truncated: true }) };
      },
    },
    {
      name: "usage",
      description: "Plan usage of your Claude account (windows with percent and reset time). With `sessionId` (project you have access to): that session's summed turn cost and tokens.",
      shape: { sessionId: z.string().min(1).max(100).optional() },
      permission: "allow",
      run: async (_ctx, a: { sessionId?: string }) => {
        const plan = deps.plans(deps.assistantDir).current() ?? null;
        if (a.sessionId === undefined) return { plan };
        const m = await model();
        await sessionOf(m, a.sessionId);
        const results = [...replay(await liveOf(a.sessionId), true).values()].filter((p): p is Extract<Part, { type: "turn_result" }> => p.type === "turn_result");
        const sum = (f: (p: (typeof results)[number]) => number) => results.reduce((n, p) => n + f(p), 0);
        return {
          plan,
          session: {
            turns: results.length,
            costUsd: Math.round(sum((p) => p.costUsd ?? 0) * 1e6) / 1e6,
            inputTokens: sum((p) => p.usage.inputTokens),
            outputTokens: sum((p) => p.usage.outputTokens),
            cacheReadTokens: sum((p) => p.usage.cacheReadTokens),
            cacheCreationTokens: sum((p) => p.usage.cacheCreationTokens),
          },
        };
      },
    },
  ];
  return tools;
};
