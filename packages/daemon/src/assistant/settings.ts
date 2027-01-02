// Assistant tools of slice "settings" (docs/spec.md "Assistant: settings"): the app's settings, Projects, worktrees and Sides.
// Secrets (tokens) are never returned and never set here. `assistantAccess` and `assistantProviders` are the user's: no tool writes them (request_access asks for it).
// Project tools need access like every other tool; project_add needs none (a new Project starts without).
import { lstatSync, statSync } from "node:fs";
import { basename, sep } from "node:path";
import { z } from "zod";
import { LOCAL_SIDE, type ProjectOverrides } from "@claude-ui/protocol";
import { ToolError } from "../daemon-mcp.ts";
import { gitFailure } from "../git-request.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

const UNKNOWN = "unknown project or session";
const SET = "[set]";
const SECRET_KEY = /token|secret|password|passwd|apikey|api_key|credential/i;
/** A value that would put a session above what the Assistant may start (docs/spec.md "Assistant: drive": never bypass). */
const BYPASS = new Set(["bypassPermissions", "dontAsk"]);
/** OpenCode settings that start a program or loosen Auto mode's policy. */
const OPENCODE_GUARDED = ["path", "autoAllow", "autoBlock", "autoEnvironment", "autoReplaceDefaults", "autoSkipPermissions", "autoOnlyPermissions", "autoUnsure"];
const CONNECT_WAIT_MS = 60_000;
const TITLE_MAX = 200;
const cut = (t: string, n = 300) => (t.length > n ? `${t.slice(0, n)}…` : t);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

type Proj = { name: string; path: string; /** As the app lists it: the key of its settings. */ raw: string; worktrees: { name: string; path: string }[] };

/** The first secret-looking key or bypass value of a patch (any depth), as a refusal message. */
export function forbiddenInPatch(v: unknown, path = ""): string | undefined {
  if (typeof v === "string" && BYPASS.has(v)) return `${path || "value"}: the Assistant cannot turn on ${v}: the user does that in Settings.`;
  if (Array.isArray(v)) return v.map((x, i) => forbiddenInPatch(x, `${path}[${i}]`)).find(Boolean);
  if (!isObj(v)) return undefined;
  for (const [k, x] of Object.entries(v)) {
    if (SECRET_KEY.test(k)) return `${path ? `${path}.` : ""}${k}: secrets (tokens, passwords) are never set by the Assistant: the user sets them in Settings.`;
    const bad = forbiddenInPatch(x, path ? `${path}.${k}` : k);
    if (bad) return bad;
  }
}

export const settingsTools: AssistantToolSet = (deps, access) => {
  const norm = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  const within = (dir: string, p: string) => p === dir || p.startsWith(dir + sep) || p.startsWith(`${dir}/`);
  const abs = (p: string) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);

  async function projectsOf(): Promise<Proj[]> {
    const list = await deps.sessions.list();
    return list.projects
      .filter((raw) => !deps.sideOf(raw))
      .map((raw) => ({
        name: basename(raw),
        path: norm(raw),
        raw,
        worktrees: (list.worktrees?.[raw] ?? []).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => ({ name: basename(w.path), path: norm(w.path) })),
      }));
  }
  /** The Project a `project` argument names (name, or the path of the Project or one of its worktrees), and the folder inside it the path named. */
  function projectOf(projects: Proj[], arg: string): Proj {
    if (!abs(arg)) {
      const named = projects.filter((p) => p.name === arg);
      if (named.length > 1) throw new ToolError(`Several projects are named ${arg}: give the path (${named.map((p) => p.path).join(", ")})`);
      if (named[0]) return named[0];
      throw new ToolError(UNKNOWN);
    }
    const c = norm(arg);
    let best: Proj | undefined;
    let len = -1;
    for (const p of projects)
      for (const dir of [p.path, ...p.worktrees.map((w) => w.path)]) if (within(dir, c) && dir.length > len) (best = p), (len = dir.length);
    if (!best) throw new ToolError(UNKNOWN);
    return best;
  }
  /** A Project with access; a worktree path or name resolves to its Project, whose access it shares. */
  async function fullProject(arg: string) {
    const p = projectOf(await projectsOf(), arg);
    access.need(p.path, p.name);
    return p;
  }
  /** Settings keys of a Project (a main checkout): the stored key (a symlinked path stays as added), else the listed path. */
  const keyOf = (p: Proj) => access.entryOf(p.path).key ?? p.raw;
  const changed = () => deps.broadcast({ type: "sessions.changed" });
  const fail = (e: { code: string; message: string }) => new ToolError(`${e.code}: ${e.message}`);

  /** Settings as the Assistant may read them: no secrets (a saved token reads "[set]"), no per-session data, and only the entries of Projects it has access to. */
  function view(): Record<string, unknown> {
    const r = deps.settingsReply();
    const s = structuredClone(r.settings) as Record<string, any>;
    delete s.back;
    delete s.discussion;
    if (typeof s.app?.icon === "string" && s.app.icon.startsWith("data:")) s.app.icon = "[image]";
    const hidden = { n: 0 };
    const keep = <T>(m: Record<string, T> | undefined) => {
      const out: Record<string, T> = {};
      for (const [cwd, v] of Object.entries(m ?? {})) {
        if (access.levelOf(cwd) === "full") out[cwd] = v;
        else hidden.n++;
      }
      return out;
    };
    const local = s.projects?.overrides?.[LOCAL_SIDE] as Record<string, ProjectOverrides> | undefined;
    const sides = Object.keys(s.projects?.overrides ?? {}).filter((k) => k !== LOCAL_SIDE);
    s.projects = { overrides: keep(local), ...(sides.length && { otherSides: sides }), lastUsed: keep(s.projects?.lastUsed?.[LOCAL_SIDE]) };
    s.labels = { ...s.labels, projects: keep(s.labels?.projects) };
    s.git = { ...s.git, commitMessageInstructions: keep(s.git?.commitMessageInstructions) };
    if (hidden.n) s.projects.withoutAccess = `${hidden.n} entries of projects without access are hidden`;
    return {
      ...s,
      // The tokens themselves live in secrets.json and never leave it: only whether one is set.
      secrets: { jiraToken: r.jiraToken ? SET : "[not set]", jiraTokens: (r.jiraTokens ?? []).length ? (r.jiraTokens ?? []).map((o) => ({ origin: o, token: SET })) : undefined, claudeAccounts: (r.claudeAccounts ?? []).map((a) => ({ id: a.id, name: a.name, token: SET })) },
    };
  }

  /** A patch replaces a per-project map whole, and settings_get hides the entries of projects without access: those stay, and a patch may not name one. */
  function mergeHidden(patch: Record<string, Record<string, unknown>>) {
    const stored = deps.settingsReply().settings as unknown as Record<string, Record<string, unknown>>;
    const out = structuredClone(patch);
    for (const [section, field] of [["labels", "projects"], ["git", "commitMessageInstructions"]] as const) {
      const given = out[section]?.[field];
      if (given === undefined) continue;
      if (!isObj(given)) throw new ToolError(`${section}.${field} must be an object keyed by project path.`);
      const hidden = Object.fromEntries(Object.entries((stored[section]?.[field] as Record<string, unknown>) ?? {}).filter(([cwd]) => access.levelOf(cwd) !== "full"));
      const bad = Object.keys(given).find((cwd) => access.levelOf(cwd) !== "full");
      if (bad) throw new ToolError(`${section}.${field}: no access to ${bad}: call request_access and wait for the user's answer.`);
      out[section]![field] = { ...hidden, ...given };
    }
    return out;
  }

  const flat = (v: unknown, path = ""): string[] => (isObj(v) ? Object.entries(v).flatMap(([k, x]) => flat(x, path ? `${path}.${k}` : k)) : [`${path}=${cut(JSON.stringify(v) ?? "", 40)}`]);

  const tools: AssistantTool[] = [
    {
      name: "settings_get",
      description:
        "Read the app's settings (Settings page: sessions, orchestration, git, shortcuts, notifications, launcher, ...). `section` (e.g. `sessions`, `git`, `secrets`) returns one section; none returns all. Tokens are never shown (a saved one reads \"[set]\"); entries of projects without access are hidden.",
      shape: { section: z.string().min(1).max(100).optional() },
      permission: "allow",
      searchHint: "settings preferences configuration options",
      run: async (_ctx, a: { section?: string }) => {
        const v = view();
        if (a.section === undefined) return v;
        if (!Object.hasOwn(v, a.section)) throw new ToolError(`Unknown section ${a.section}. Sections: ${Object.keys(v).join(", ")}`);
        return { [a.section]: v[a.section] };
      },
    },
    {
      name: "settings_set",
      description:
        "Change settings: `patch` is `{section: {field: value}}` as returned by settings_get (e.g. `{\"chat\": {\"visualize\": false}}`); only the fields named change, and a wrong value is refused with the rule. Not settable here: secrets (tokens), `projects` (use project_settings_set), the editor command, the bypass-permissions launcher option and any bypass mode. The user approves this call.",
      shape: { patch: z.record(z.string(), z.record(z.string(), z.unknown())) },
      permission: "ask",
      searchHint: "settings change set preference option shortcut",
      title: (_c, i) => cut(`Change settings: ${flat(i.patch).slice(0, 4).join(", ")}`, TITLE_MAX),
      run: async (_ctx, a: { patch: Record<string, Record<string, unknown>> }) => {
        const bad = forbiddenInPatch(a.patch);
        if (bad) throw new ToolError(bad);
        if (Object.hasOwn(a.patch, "projects")) throw new ToolError("projects: change a project's settings with project_settings_set; access to a project is the user's (request_access asks for it).");
        if (Object.hasOwn(a.patch, "editor")) throw new ToolError("editor: the command runs on the user's desktop: the user changes it in Settings.");
        if (Object.hasOwn(a.patch, "launcher")) throw new ToolError("launcher: start options (folders served, network, bypass permissions) are the user's: they change them in Settings.");
        const cx = a.patch.codex;
        const own = isObj(cx) ? ["path", "enabled"].find((k) => Object.hasOwn(cx, k)) : undefined;
        if (own) throw new ToolError(`codex.${own}: it decides ${own === "path" ? "what" : "whether"} Codex runs: the user changes it in Settings.`);
        const op = a.patch.opencode;
        const guarded = isObj(op) ? OPENCODE_GUARDED.find((k) => Object.hasOwn(op, k)) : undefined;
        if (guarded) throw new ToolError(`opencode.${guarded}: it decides what OpenCode runs or what Auto mode lets through: the user changes it in Settings.`);
        const merged = mergeHidden(a.patch);
        const err = deps.settingsWrite(merged as never);
        if (err) throw fail(err);
        return { ok: true };
      },
    },
    {
      name: "project_settings_get",
      description: "Read the settings of one project you have access to: engine, model, effort, mode, account, inline task, commit message, history, Jira overrides, `assistantAccess` and `assistantProviders`. `project`: name or path.",
      shape: { project: z.string().min(1).max(4096) },
      permission: "allow",
      searchHint: "project settings overrides",
      run: async (_ctx, a: { project: string }) => {
        const p = await fullProject(a.project);
        return { project: p.name, path: p.path, overrides: access.entryOf(p.path).o };
      },
    },
    {
      name: "project_settings_set",
      description:
        "Change settings of one project you have access to. `overrides` is merged into the project's: each field named replaces that field (a group like `commitMessage` is replaced whole); `null` removes a field. Fields: engine, model, effort, mode, account, inlineTask, commitMessage, history, jira. `assistantAccess` and `assistantProviders` are never set here: only the user (Project settings) or request_access. The user approves this call.",
      shape: { project: z.string().min(1).max(4096), overrides: z.record(z.string(), z.unknown()) },
      permission: "ask",
      searchHint: "project settings overrides model engine mode",
      title: (_c, i) => cut(`Change settings of project ${String(i.project)}: ${flat(i.overrides).slice(0, 4).join(", ")}`, TITLE_MAX),
      run: async (_ctx, a: { project: string; overrides: Record<string, unknown> }) => {
        // Before anything is looked up: the refusal names the way in, whatever the project.
        if (Object.hasOwn(a.overrides, "assistantAccess") || Object.hasOwn(a.overrides, "assistantProviders")) throw new ToolError("assistantAccess and assistantProviders are the user's: they are never set by a tool. Call request_access and the user approves it, or they set it in Project settings.");
        const bad = forbiddenInPatch(a.overrides);
        if (bad) throw new ToolError(bad);
        const p = await fullProject(a.project);
        const { o } = access.entryOf(p.path);
        const next: Record<string, unknown> = { ...o };
        for (const [k, v] of Object.entries(a.overrides)) {
          if (v === null) delete next[k];
          else next[k] = v;
        }
        const err = deps.projectSettingsWrite(keyOf(p), Object.keys(next).length ? (next as ProjectOverrides) : null);
        if (err) throw fail(err);
        return { project: p.name, overrides: access.entryOf(p.path).o };
      },
    },
    {
      name: "project_add",
      description:
        "Add a folder of this computer to the user's Projects (as Open project does; the folder must be inside the folders claude-ui may use). The new project has no access for you: call request_access to use it. The user approves this call.",
      shape: { path: z.string().min(1).max(4096) },
      permission: "ask",
      searchHint: "project add open folder",
      title: (_c, i) => cut(`Add project ${String(i.path)}`, TITLE_MAX),
      run: async (_ctx, a: { path: string }) => {
        if (!abs(a.path)) throw new ToolError("Give an absolute path.");
        if (deps.sideOf(a.path)) throw new ToolError("Only projects of this computer can be added here.");
        const cwd = deps.allowed(a.path);
        if (!cwd || norm(cwd) === norm(deps.assistantDir)) throw new ToolError(`Not a folder claude-ui may use: ${a.path}`);
        let dir = false;
        try {
          dir = statSync(cwd).isDirectory();
        } catch {}
        if (!dir) throw new ToolError(`Not a folder on this computer: ${a.path}`);
        const known = (await projectsOf()).find((p) => p.path === norm(cwd));
        if (known) return { project: known.name, path: known.path, added: false, access: access.levelOf(known.path) === "full" };
        // A path the user once gave access and removed: the new project starts without (the access was a grant for that listing).
        // Only an entry stored for this exact folder: a worktree of a Project with access falls back to its main checkout's entry, which stays.
        const left = access.entryOf(cwd);
        if (left.key !== undefined && norm(left.key) === norm(cwd) && left.o.assistantAccess) {
          const { assistantAccess: _x, assistantProviders: _p, ...rest } = left.o;
          const err = deps.projectSettingsWrite(left.key, Object.keys(rest).length ? rest : null);
          if (err) throw fail(err);
        }
        try {
          deps.projects.open(cwd);
        } catch (e) {
          throw new ToolError(`Not added: ${(e as Error).message}`);
        }
        changed();
        // A linked worktree of a Project with access takes that Project's access.
        const has = access.levelOf(cwd) === "full";
        return { project: basename(cwd), path: norm(cwd), added: true, access: has, ...(!has && { note: "No access yet: call request_access to use it." }) };
      },
    },
    {
      name: "project_remove",
      description: "Remove a project you have access to from the user's Projects list (its folder, worktrees and session transcripts stay on disk). `project`: name or path of the project itself. The user approves this call.",
      shape: { project: z.string().min(1).max(4096) },
      permission: "ask",
      searchHint: "project remove delete list",
      title: (_c, i) => cut(`Remove project ${String(i.project)} from the list (its files stay)`, TITLE_MAX),
      run: async (_ctx, a: { project: string }) => {
        const p = await fullProject(a.project);
        if (abs(a.project) && norm(a.project) !== p.path) throw new ToolError(`${a.project} is not a project itself but inside ${p.name}: give the project's path (${p.path}).`);
        const { key, o } = access.entryOf(p.path);
        try {
          deps.projects.remove(p.raw);
        } catch (e) {
          throw new ToolError(`Not removed: ${(e as Error).message}`);
        }
        // The access was the user's grant for this listing: adding the folder again starts without it.
        if (key !== undefined && o.assistantAccess) {
          const { assistantAccess: _x, assistantProviders: _p, ...rest } = o;
          const err = deps.projectSettingsWrite(key, Object.keys(rest).length ? rest : null);
          if (err) console.error(`assistant: access of a removed project not cleared: ${err.message}`);
        }
        changed();
        return { removed: p.name, path: p.path };
      },
    },
    {
      name: "worktree_create",
      description:
        "Create a linked git worktree of a project you have access to, under `<project>/.claude/worktrees/<name>`, on a new branch `branch` (default `worktree-<name>`) started from `base` (default: the remote's default branch). Give `branch` or `name`. The user approves this call.",
      shape: {
        project: z.string().min(1).max(4096),
        branch: z.string().min(1).max(200).optional(),
        base: z.string().min(1).max(200).optional(),
        name: z.string().min(1).max(100).optional(),
      },
      permission: "ask",
      searchHint: "worktree create branch git",
      title: (_c, i) => cut(`Create worktree ${String(i.branch ?? i.name ?? "")} in ${String(i.project)}${i.base ? ` from ${String(i.base)}` : ""}`, TITLE_MAX),
      run: async (_ctx, a: { project: string; branch?: string; base?: string; name?: string }) => {
        const p = await fullProject(a.project);
        if (!a.branch && !a.name) throw new ToolError("Give a branch or a name.");
        try {
          const r = await deps.createIn(p.path, { ...(a.name && { name: a.name }), ...(a.branch && { branch: a.branch }), ...(a.base && { base: a.base }) });
          return { path: r.path, branch: r.branch };
        } catch (e) {
          throw new ToolError(`Worktree not created: ${gitFailure(e).message}`);
        }
      },
    },
    {
      name: "worktree_remove",
      description:
        "Remove a linked worktree of a project you have access to (folder and the branch this app created; the main checkout never). `worktree`: its name or path. Refused while a session in it runs, and when it holds uncommitted or unpushed work. The user approves this call.",
      shape: { project: z.string().min(1).max(4096), worktree: z.string().min(1).max(4096) },
      permission: "ask",
      searchHint: "worktree remove delete",
      title: (_c, i) => cut(`Remove worktree ${String(i.worktree)} of ${String(i.project)}`, TITLE_MAX),
      run: async (_ctx, a: { project: string; worktree: string }) => {
        const p = await fullProject(a.project);
        const hits = abs(a.worktree) ? p.worktrees.filter((w) => w.path === norm(a.worktree)) : p.worktrees.filter((w) => w.name === a.worktree);
        if (hits.length !== 1) throw new ToolError(hits.length ? `Several worktrees are named ${a.worktree}: give the path.` : `${p.name} has no linked worktree ${a.worktree}.`);
        const path = hits[0]!.path;
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new ToolError("The worktree path is a symbolic link: not removed.");
        try {
          await deps.removeIn(p.path, path, { expectSafe: true });
        } catch (e) {
          const f = gitFailure(e);
          throw new ToolError(`Worktree not removed: ${f.message}`);
        }
        return { removed: hits[0]!.name, path };
      },
    },
    {
      name: "sides_list",
      description: "List the Sides (WSL distros, Docker containers, SSH hosts) with their state: off, starting, ready, reconnecting or error (and the reason). Only this computer's own projects are yours: a Side's projects have no access.",
      shape: {},
      permission: "allow",
      searchHint: "sides wsl docker ssh remote",
      run: async () => ({
        sides: (deps.sides?.list() ?? []).map((s) => ({ side: s.label, id: s.id, state: s.state, ...(s.message && { message: cut(s.message) }), ...(s.autoStart && { startWithClaudeUi: true }), ...(s.update && { updateNeeded: true }) })),
      }),
    },
    {
      name: "side_connect",
      description: "Start a Side (connect its Hub: installs claude-ui there when needed) and wait up to a minute for it. `side`: its label or id from sides_list. Its projects still have no access for you. The user approves this call.",
      shape: { side: z.string().min(1).max(200) },
      permission: "ask",
      searchHint: "side connect start wsl docker ssh",
      title: (_c, i) => cut(`Connect Side ${String(i.side)}`, TITLE_MAX),
      run: async (_ctx, a: { side: string }) => {
        const sides = deps.sides;
        if (!sides) throw new ToolError("This daemon has no Sides.");
        const hit = sides.list().filter((s) => s.id !== LOCAL_SIDE && (s.id === a.side || s.label === a.side));
        if (hit.length !== 1) throw new ToolError(hit.length ? `Several Sides match ${a.side}: give the id.` : `Unknown Side ${a.side}: see sides_list.`);
        const s = hit[0]!;
        if (s.missing) throw new ToolError(`${s.label} is not available now (a stopped container, a removed host).`);
        if (s.state === "ready") return { side: s.label, state: "ready" };
        const started = sides.start(s.id).then(() => undefined, (e: Error) => ({ error: e.message }));
        const first = await Promise.race([started, new Promise<"wait">((r) => setTimeout(() => r("wait"), CONNECT_WAIT_MS).unref())]);
        if (first && first !== "wait") throw new ToolError(`${s.label} did not start: ${cut(first.error)}`);
        const now = sides.list().find((x) => x.id === s.id);
        return { side: s.label, state: now?.state ?? "starting", ...(first === "wait" && { note: "Still starting: check sides_list later." }), ...(now?.message && { message: cut(now.message) }) };
      },
    },
  ];
  return tools;
};
