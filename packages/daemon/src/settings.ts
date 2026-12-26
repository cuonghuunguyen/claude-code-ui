// App-wide settings (docs/spec.md "Settings"): settings.json in the config dir, shared by the daemons of one user like projects.json.
// A new setting = a field in `Settings`, `DEFAULTS` and `CHECKS`; the store, the wire messages and the dialog's patch need no change.
import { isAbsolute } from "node:path";
import { createJsonFile } from "./json-file.ts";
import { marksOk } from "./back-marks.ts";
import { discussionsOk, sanitizeDiscussions } from "./discussions.ts";
import { ASSISTANT_PROVIDER_KEY, COLD_CACHE_COMPACT_MODES, EFFORTS, ENGINES, parseEditorCommand, PROJECT_OVERRIDES_SIDES_MAX, APP_ICON_MAX, COMMIT_INSTRUCTION_MAX, AUTO_REPOSITORY_DETECTION, DEFAULT_BRANCH_TEMPLATE, jiraUrlProblem, JIRA_HTTPS_RULE, LABEL_EMOJI_MAX, LABEL_ENTRIES_MAX, LABEL_ICON_MAX, LABEL_NAME_MAX, SESSION_MODES, WORKER_MODES, type BackMark, type Discussion, type LastUsed, type ProjectOverrides, type Settings, type SettingsPatch } from "@claude-ui/protocol";

export const DEFAULTS: Settings = { orchestration: { enabled: false, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude", coldCacheCompact: "always" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, codex: { path: "", enabled: false }, usageLimit: { autoContinue: true }, focus: { nextForYou: false }, notifications: { desktop: true }, power: { keepAwake: false }, performance: { monitor: true }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "", codexModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: ["**/node_modules/**", "**/.git/**"] }, jira: { url: "", email: "", template: DEFAULT_BRANCH_TEMPLATE, jql: "" }, git: { autoRepositoryDetection: true, repositoryScanIgnoredFolders: ["node_modules"], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "", commitMessageCodexModel: "" }, launcher: { port: 4280, roots: [], tailscale: false, lan: false, allowBypass: false, updateCheck: true, osNotify: true, open: true }, labels: { projects: {}, sides: {} }, projects: { overrides: {}, lastUsed: {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" }, workspaces: { list: [] } };

/**
 * `patch`: a stricter rule for a new value only; a stored value that fails it is kept (and refused at use), never emptied.
 * `stored`: reads a stored value that may be partly invalid and returns what is usable (instead of `valid` all or nothing).
 * `normalize`: the form a valid patched value is stored in.
 */
type Check = { valid: (v: unknown) => boolean; label: string; rule: string; problem?: (v: unknown) => string | undefined; patch?: (v: unknown) => boolean; patchRule?: string; stored?: (v: unknown) => unknown; normalize?: (v: unknown) => unknown };
const jiraUrl = (v: unknown) => {
  if (typeof v !== "string" || v.length > 500) return false;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && !u.search && !u.hash;
  } catch {
    return false;
  }
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const bool = (label: string): Check => ({ valid: (v) => typeof v === "boolean", label, rule: "on or off" });
const strings = (label: string, item: (s: string) => boolean = () => true, rule = "at most 50 entries of at most 260 characters"): Check => ({
  valid: (v) => Array.isArray(v) && v.length <= 50 && v.every((s) => typeof s === "string" && s.length >= 1 && s.length <= 260 && !s.includes("\0") && item(s)),
  label,
  rule,
});
/** Auto mode rule bullets: at most 50 of 1..1000 characters, no control character (a rule must not open a prompt heading). */
const rules = (label: string): Check => ({
  valid: (v) => Array.isArray(v) && v.length <= 50 && v.every((s) => typeof s === "string" && s.length >= 1 && s.length <= 1000 && !/[\0-\x1f\x7f]/.test(s)),
  label,
  rule: "at most 50 rules of at most 1000 characters on one line",
});
const permissionNames = (label: string): Check => ({
  valid: (v) => Array.isArray(v) && v.length <= 50 && v.every((s) => typeof s === "string" && s.length >= 1 && s.length <= 100 && !/[\s\0-\x1f\x7f]/.test(s)),
  label,
  rule: "at most 50 permission names of at most 100 characters without spaces",
});
const relativeEntry = (s: string) => !/^([\\/]|[A-Za-z]:)/.test(s) && s.split(/[\\/]/).every((seg) => seg !== ".." && seg.toLowerCase() !== ".git") && s.split(/[\\/]/).some((seg) => seg !== "" && seg !== ".");
export const DATA_ICON = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
/** An emoji (no whitespace or control characters) or a raster data URL of at most `max` characters. */
const iconOk = (icon: string, max: number) => (icon.startsWith("data:") ? icon.length <= max && DATA_ICON.test(icon) : icon.length >= 1 && icon.length <= LABEL_EMOJI_MAX && !/[\s\0-\x1f\x7f]/.test(icon));
/** A label name: 1..LABEL_NAME_MAX characters, no control characters, not only whitespace. */
export const nameOk = (name: unknown) => typeof name === "string" && name.length <= LABEL_NAME_MAX && name.trim() !== "" && !/[\0-\x1f\x7f]/.test(name);
const labelOk = (l: unknown) => {
  if (!isObj(l) || !Object.keys(l).length || Object.keys(l).some((k) => k !== "name" && k !== "icon")) return false;
  const { name, icon } = l;
  if (name !== undefined && !nameOk(name)) return false;
  if (icon === undefined) return true;
  if (typeof icon !== "string") return false;
  return icon.startsWith("data:") ? icon.length <= LABEL_ICON_MAX && DATA_ICON.test(icon) : icon.length >= 1 && icon.length <= LABEL_EMOJI_MAX && !/[\s\0-\x1f\x7f]/.test(icon);
};
// shortcut: the whole map is one setting (up to 200 x 32 KB) and a patch replaces it, so two browsers saving at the same instant lose one entry; split into per-key patches if it shows up.
const labels = (label: string): Check => ({
  valid: (v) => isObj(v) && Object.keys(v).length <= LABEL_ENTRIES_MAX && Object.entries(v).every(([k, l]) => k.length >= 1 && k.length <= 4096 && !k.includes("\0") && labelOk(l)),
  label,
  rule: `at most ${LABEL_ENTRIES_MAX} entries, each with a name (1 to ${LABEL_NAME_MAX} characters) and/or an icon (an emoji or a small png, webp or jpeg image)`,
});
const WORKSPACES_MAX = 50;
const workspaceOk = (w: unknown) => {
  if (!isObj(w) || Object.keys(w).some((k) => k !== "id" && k !== "name" && k !== "icon" && k !== "projects")) return false;
  const { id, name, icon, projects } = w;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || id === "all" || !nameOk(name)) return false;
  if (icon !== undefined && !(typeof icon === "string" && !icon.startsWith("data:") && iconOk(icon, LABEL_ICON_MAX))) return false;
  return Array.isArray(projects) && projects.length <= LABEL_ENTRIES_MAX && projects.every((p) => typeof p === "string" && keyOk(p)) && new Set(projects).size === projects.length;
};
const workspaces: Check = {
  valid: (v) =>
    Array.isArray(v) &&
    v.length <= WORKSPACES_MAX &&
    v.every(workspaceOk) &&
    new Set(v.map((w) => w.id)).size === v.length &&
    new Set(v.map((w) => w.name.trim().toLowerCase())).size === v.length,
  label: "Workspaces",
  rule: `at most ${WORKSPACES_MAX} entries, each with an id, a unique name (1 to ${LABEL_NAME_MAX} characters), an emoji at most and ${LABEL_ENTRIES_MAX} projects without repeats`,
};
const instruction = (v: unknown, min: number) => typeof v === "string" && v.length >= min && v.length <= COMMIT_INSTRUCTION_MAX && !v.includes("\0");
// shortcut: the whole map is one setting and a patch replaces it (see labels); split into per-key patches if two browsers collide.
const instructions = (label: string): Check => ({
  valid: (v) => isObj(v) && Object.keys(v).length <= LABEL_ENTRIES_MAX && Object.entries(v).every(([k, t]) => k.length >= 1 && k.length <= 4096 && !k.includes("\0") && instruction(t, 1)),
  label,
  rule: `at most ${LABEL_ENTRIES_MAX} entries of 1 to ${COMMIT_INSTRUCTION_MAX} characters`,
});
const overrideText = (c: Check) => (v: unknown) => v !== "" && c.valid(v);
/** One Project's overrides: only known fields, each under the rule of its global setting for a new value, an empty string is not a value (unset = absent). */
const overridesOk = (o: unknown): o is ProjectOverrides => {
  if (!isObj(o)) return false;
  const fields: Record<string, (v: unknown) => boolean> = {
    engine: CHECKS.sessions.engine.valid,
    model: (v) => typeof v === "string" && v.length >= 1 && v.length <= 200 && !/[\0-\x1f\x7f]/.test(v),
    effort: (v) => (EFFORTS as unknown[]).includes(v),
    // A mode of the daemon's list (SESSION_MODES has no bypassPermissions): the daemon's allow-bypass flag is never an override.
    mode: CHECKS.sessions.defaultMode.valid,
    account: CHECKS.claude.account.valid,
    // Whether the Assistant has access to the Project (docs/spec.md "Assistant: access"); unset = none.
    assistantAccess: (v) => v === "full" || v === "none",
    assistantProviders: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 50 && new Set(v).size === v.length && v.every((k) => typeof k === "string" && ASSISTANT_PROVIDER_KEY.test(k)),
  };
  const groups: Record<string, Record<string, (v: unknown) => boolean>> = {
    inlineTask: { model: overrideText(CHECKS.inlineTask.model), openCodeModel: overrideText(CHECKS.inlineTask.openCodeModel), codexModel: overrideText(CHECKS.inlineTask.codexModel) },
    commitMessage: { engine: CHECKS.git.commitMessageEngine.valid, model: overrideText(CHECKS.git.commitMessageModel), openCodeModel: overrideText(CHECKS.git.commitMessageOpenCodeModel), codexModel: overrideText(CHECKS.git.commitMessageCodexModel) },
    history: { enabled: CHECKS.history.enabled.valid },
    jira: { url: overrideText({ ...CHECKS.jira.url, valid: CHECKS.jira.url.patch ?? CHECKS.jira.url.valid }), email: overrideText(CHECKS.jira.email), jql: overrideText(CHECKS.jira.jql), template: overrideText(CHECKS.jira.template) },
  };
  return Object.entries(o).every(([k, v]) => {
    if (v === undefined) return true;
    if (Object.hasOwn(fields, k)) return fields[k]!(v);
    const g = Object.hasOwn(groups, k) ? groups[k] : undefined;
    return !!g && isObj(v) && Object.entries(v).every(([f, x]) => x === undefined || (Object.hasOwn(g, f) && g[f]!(x)));
  });
};
/** Without the fields that are unset (undefined) or empty groups; undefined when nothing is left. */
const pruneOverrides = (o: ProjectOverrides): ProjectOverrides | undefined => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (isObj(v)) {
      const g = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));
      if (Object.keys(g).length) out[k] = g;
    } else out[k] = v;
  }
  return Object.keys(out).length ? (out as ProjectOverrides) : undefined;
};
const keyOk = (k: string) => k.length >= 1 && k.length <= 4096 && !k.includes("\0");
/** `Object.fromEntries` creates own properties: a key "__proto__" never reaches a prototype. */
const overridesMap = (v: Record<string, unknown>, keep: (o: unknown) => boolean): Record<string, Record<string, ProjectOverrides>> =>
  Object.fromEntries(
    Object.entries(v)
      .filter(([side, projects]) => keyOk(side) && isObj(projects))
      .slice(0, PROJECT_OVERRIDES_SIDES_MAX)
      .map(([side, projects]) => [side, Object.fromEntries(Object.entries(projects as Record<string, unknown>).filter(([cwd, o]) => keyOk(cwd) && keep(o)).slice(0, LABEL_ENTRIES_MAX).map(([cwd, o]) => [cwd, pruneOverrides(o as ProjectOverrides)]).filter((e): e is [string, ProjectOverrides] => !!e[1]))] as const)
      .filter(([, projects]) => Object.keys(projects).length),
  );
/** A file written while the Assistant had a "status" level reads as "none" (the level is gone: access is full or none). */
const legacyAccess = (v: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(v).map(([side, projects]) => [
      side,
      isObj(projects) ? Object.fromEntries(Object.entries(projects).map(([cwd, o]) => [cwd, isObj(o) && o.assistantAccess === "status" ? { ...o, assistantAccess: "none" } : o])) : projects,
    ]),
  );
// A settings.set patch replaces the whole map (old clients); `setProject` merges one Project's entry (GH-903).
const overrides = (label: string): Check => ({
  valid: (v) =>
    isObj(v) &&
    Object.keys(v).length <= PROJECT_OVERRIDES_SIDES_MAX &&
    Object.entries(v).every(([side, projects]) => keyOk(side) && isObj(projects) && Object.keys(projects).length <= LABEL_ENTRIES_MAX && Object.entries(projects).every(([cwd, o]) => keyOk(cwd) && overridesOk(o))),
  label,
  // The whole map is one value: name the first Jira URL it refuses instead of the whole-map rule.
  problem: (v) => {
    const url = Object.values(isObj(v) ? v : {}).flatMap((projects) => Object.values(isObj(projects) ? projects : {})).map((o) => (isObj(o) && isObj(o.jira) ? o.jira.url : undefined)).find((u) => typeof u === "string" && u !== "" && !CHECKS.jira.url.patch!(u));
    return url === undefined ? undefined : (jiraUrlProblem(url as string) ?? `${CHECKS.jira.url.label} must be ${CHECKS.jira.url.patchRule}`);
  },
  rule: `at most ${PROJECT_OVERRIDES_SIDES_MAX} machines with at most ${LABEL_ENTRIES_MAX} projects each, a project holding only known fields of valid values`,
  // A hand-edited entry that fails drops alone; the others stay.
  // The rule of a new value too: the whole map is written back on every change, and one entry a patch would refuse would refuse every later write (overrides have no legacy values).
  stored: (v) => (isObj(v) ? overridesMap(legacyAccess(v), (o) => overridesOk(o)) : undefined),
  normalize: (v) => overridesMap(v as Record<string, unknown>, () => true),
});
type LastUsedMap = Record<string, Record<string, LastUsed>>;
/** One Project's last choice: a known Engine, a model and an effort under the overrides' rules, nothing else. */
const lastUsedOk = (o: unknown): o is LastUsed =>
  isObj(o) &&
  CHECKS.sessions.engine.valid(o.engine) &&
  Object.entries(o).every(([k, v]) => v === undefined || k === "engine" || ((k === "model" || k === "effort") && overridesOk({ [k]: v })));
/** The valid entries, at most PROJECT_OVERRIDES_SIDES_MAX Sides of LABEL_ENTRIES_MAX Projects (the newest: an entry is appended when written). */
const lastUsedMap = (v: unknown): LastUsedMap =>
  Object.fromEntries(
    Object.entries(isObj(v) ? v : {})
      .filter(([side, projects]) => keyOk(side) && isObj(projects))
      .slice(-PROJECT_OVERRIDES_SIDES_MAX)
      .map(([side, projects]) => [side, Object.fromEntries(Object.entries(projects as Record<string, unknown>).filter((e): e is [string, LastUsed] => keyOk(e[0]) && lastUsedOk(e[1])).slice(-LABEL_ENTRIES_MAX))] as const)
      .filter(([, projects]) => Object.keys(projects).length),
  );
const intIn = (label: string, min: number, max: number): Check => ({ valid: (v) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max, label, rule: `a whole number from ${min} to ${max}` });
/** Per field: is `v` valid. A stored field that fails falls back to its default; a patched one is refused with "<label> must be <rule>". */
const CHECKS: { [S in keyof Settings]: { [K in keyof Settings[S]]: Check } } = {
  orchestration: {
    enabled: bool("Enable orchestration"),
    workerCap: intIn("Maximum workers per tree", 1, 20),
    closeFinished: bool("Close finished workers"),
    workerMode: { valid: (v) => (WORKER_MODES as readonly unknown[]).includes(v), label: "Worker mode", rule: `one of ${WORKER_MODES.join(", ")}` },
    workerNotifications: bool("Notifications from workers"),
  },
  sessions: {
    defaultMode: { valid: (v) => (SESSION_MODES as readonly unknown[]).includes(v), label: "Default permission mode", rule: `one of ${SESSION_MODES.join(", ")}` },
    engine: { valid: (v) => (ENGINES as readonly unknown[]).includes(v), label: "Engine", rule: `one of ${ENGINES.join(", ")}` },
    coldCacheCompact: { valid: (v) => (COLD_CACHE_COMPACT_MODES as readonly unknown[]).includes(v), label: "Quick compact on a cold cache", rule: `one of ${COLD_CACHE_COMPACT_MODES.join(", ")}` },
  },
  codex: { path: { valid: (v) => typeof v === "string" && v.length <= 1000 && !v.includes("\0") && (v === "" || isAbsolute(v)), label: "Codex binary path", rule: "empty (find codex on PATH) or an absolute path" }, enabled: bool("Codex engine") },
  opencode: { path: { valid: (v) => typeof v === "string" && v.length <= 1000 && !v.includes("\0") && (v === "" || isAbsolute(v)), label: "OpenCode binary path", rule: "empty (find opencode on PATH) or an absolute path" },
    autoModel: { valid: (v) => typeof v === "string" && v.length <= 200 && !/[\0-\x1f]/.test(v) && (v === "" || /^[^/\s]+\/\S+$/.test(v)), label: "Auto mode classifier model", rule: "empty or provider/model of at most 200 characters" },
    autoAllow: rules("Auto mode allow rules"),
    autoBlock: rules("Auto mode block rules"),
    autoEnvironment: rules("Auto mode environment"),
    autoReplaceDefaults: bool("Auto mode replaces the default rules"),
    autoSkipPermissions: permissionNames("Auto mode never decides"),
    autoOnlyPermissions: permissionNames("Auto mode decides only"),
    autoUnsure: { valid: (v) => v === "ask" || v === "block", label: "Auto mode when unsure", rule: "ask or block" },
    autoModeLog: { valid: (v) => typeof v === "boolean", label: "Auto mode decision log", rule: "true or false" },
    autoModeLogMaxMB: { valid: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000, label: "Auto mode decision log size limit", rule: "an integer from 1 to 1000 (MB)" } },
  usageLimit: { autoContinue: bool("Continue automatically after a usage limit resets") },
  focus: { nextForYou: bool("Next for you suggestions on the Focus page") },
  notifications: { desktop: bool("Desktop notifications") },
  power: { keepAwake: bool("Keep computer awake") },
  performance: { monitor: bool("Performance monitor") },
  chrome: { enabled: bool("Claude in Chrome") },
  chat: { visualize: bool("Inline visualizations") },
  terminalAccess: { enabled: bool("Let sessions use open terminals") },
  inlineTask: {
    enabled: bool("Inline tasks"),
    model: { valid: (v) => typeof v === "string" && v.length >= 1 && v.length <= 100 && !/[\0-\x1f]/.test(v), label: "Inline task model", rule: "1 to 100 characters" },
    openCodeModel: { valid: (v) => typeof v === "string" && v.length <= 200 && !/[\0-\x1f]/.test(v) && (v === "" || /^[^/\s]+\/\S+$/.test(v)), label: "Inline task OpenCode model", rule: "empty or provider/model of at most 200 characters" },
    codexModel: { valid: (v) => typeof v === "string" && v.length <= 200 && !/[\0-\x1f\s]/.test(v), label: "Inline task Codex model", rule: "empty or a model name of at most 200 characters without spaces" },
  },
  fork: { enabled: bool("Fork subagents") },
  claude: { account: { valid: (v) => typeof v === "string" && v.length <= 64, label: "Claude account", rule: "a string of at most 64 characters" } },
  history: { enabled: bool("Local history"), exclude: strings("Local history excluded paths") },
  jira: {
    url: { valid: (v) => v === "" || jiraUrl(v), label: "Jira URL", rule: "empty or an http(s) address without user name or password", patch: (v) => v === "" || (jiraUrl(v) && !jiraUrlProblem(v as string)), patchRule: "empty or an https address without user name or password (http only for localhost or 127.0.0.1)" },
    email: { valid: (v) => typeof v === "string" && v.length <= 254 && !/[\s]/.test(v), label: "Jira email", rule: "an email address" },
    template: { valid: (v) => typeof v === "string" && v.length >= 1 && v.length <= 200 && !/[\0-\x1f]/.test(v), label: "Branch template", rule: "1 to 200 characters" },
    jql: { valid: (v) => typeof v === "string" && v.length <= 2000 && !/[\0-\x08\x0b-\x1f]/.test(v), label: "Ticket filter", rule: "JQL of at most 2000 characters" },
  },
  git: {
    autoRepositoryDetection: { valid: (v) => (AUTO_REPOSITORY_DETECTION as readonly unknown[]).includes(v), label: "Auto repository detection", rule: `one of ${AUTO_REPOSITORY_DETECTION.join(", ")}` },
    repositoryScanIgnoredFolders: strings("Repository scan ignored folders", (s) => !/[\\/]/.test(s), "at most 50 folder names (no / or \\) of at most 260 characters"),
    scanRepositories: strings("Scan repositories", relativeEntry, "at most 50 relative paths without .. or .git, of at most 260 characters"),
    ignoredRepositories: strings("Ignored repositories"),
    detectSubmodules: bool("Detect submodules"),
    ignoreSubmodules: bool("Ignore submodules"),
    commitMessageInstruction: { valid: (v) => instruction(v, 0), label: "Commit message instruction", rule: `at most ${COMMIT_INSTRUCTION_MAX} characters` },
    commitMessageInstructions: instructions("Commit message instructions per project"),
    commitMessageWarm: bool("Keep commit message generator warm"),
    commitMessageEngine: { valid: (v) => (ENGINES as readonly unknown[]).includes(v), label: "Commit message generator engine", rule: `one of ${ENGINES.join(", ")}` },
    commitMessageModel: { valid: (v) => typeof v === "string" && v.length >= 1 && v.length <= 200 && !/[\0-\x1f\x7f]/.test(v), label: "Commit message generator model", rule: "1 to 200 characters" },
    commitMessageOpenCodeModel: { valid: (v) => typeof v === "string" && v.length <= 200 && !/[\0-\x1f]/.test(v) && (v === "" || /^[^/\s]+\/\S+$/.test(v)), label: "Commit message generator OpenCode model", rule: "empty or provider/model of at most 200 characters" },
    commitMessageCodexModel: { valid: (v) => typeof v === "string" && v.length <= 200 && !/[\0-\x1f\x7f\s]/.test(v), label: "Commit message generator Codex model", rule: "empty or a model name of at most 200 characters without spaces" },
  },
  launcher: {
    port: intIn("Port", 1, 65535),
    roots: strings("Roots", (s) => isAbsolute(s), "at most 50 absolute paths of at most 260 characters"),
    tailscale: bool("Tailscale"),
    lan: bool("LAN"),
    allowBypass: bool("Allow bypass permissions"),
    updateCheck: bool("Check for updates"),
    osNotify: bool("Desktop notification on this computer"),
    open: bool("Open browser at start"),
  },
  labels: { projects: labels("Project names and icons"), sides: labels("Machine names and icons") },
  workspaces: { list: workspaces },
  projects: {
    overrides: overrides("Project overrides"),
    // Written only by the daemon at session.create (`setLastUsed`): a whole-map patch would undo another daemon's write.
    lastUsed: { valid: (v) => isObj(v), label: "Last used per Project", rule: "valid", patch: () => false, patchRule: "recorded by the daemon when a session is created", stored: (v) => (isObj(v) ? lastUsedMap(v) : undefined) },
  },
  editor: {
    command: { valid: (v) => v === "" || (typeof v === "string" && v.length <= 1024 && !/[\0\r\n]/.test(v) && !!parseEditorCommand(v)[0]), label: "Editor command", rule: "one line, at most 1024 characters, with a program first and balanced quotes" },
    name: { valid: (v) => v === "" || nameOk(v), label: "Editor name", rule: `empty or 1 to ${LABEL_NAME_MAX} characters, not only spaces, without control characters` },
  },
  // Written only by back.set / back.done / back.brief and the reminder runner (one mark at a time): a whole-map patch would undo their writes.
  back: { marks: { valid: marksOk, label: "Back marks", rule: "valid", patch: () => false, patchRule: "changed with back.set, back.done or back.brief" } },
  // Written only by discussion.* (one change at a time): a whole-map patch would undo their writes.
  discussion: { byOwner: { valid: discussionsOk, stored: sanitizeDiscussions, label: "Discussions", rule: "valid", patch: () => false, patchRule: "changed with discussion.point, discussion.done, discussion.end and the other discussion.* requests" } },
  app: { icon: { valid: (v) => typeof v === "string" && (v === "" || iconOk(v, APP_ICON_MAX)), label: "App icon", rule: "empty (the built-in icon), an emoji, or a square png, webp or jpeg image of at most 300 KB" }, name: { valid: (v) => v === "" || nameOk(v), label: "App name", rule: `empty (Claude UI) or 1 to ${LABEL_NAME_MAX} characters, no control characters, not only spaces` } },
};
/**
 * Where each section lives: `synced` = copied to a Side the Hub started (a coordinator there gets the same orchestration settings),
 * `hub` = never sent. A new section without a scope is a typecheck error.
 */
export const SETTINGS_SCOPE: { [S in keyof Settings]: "synced" | "hub" } = {
  orchestration: "synced",
  sessions: "synced",
  opencode: "synced",
  // A path names a binary of one machine. `sideSettings` sends the switch alone, to a Side that knows it.
  codex: "hub",
  usageLimit: "synced",
  focus: "synced",
  notifications: "synced",
  power: "synced",
  performance: "synced",
  chrome: "synced",
  chat: "synced",
  terminalAccess: "synced",
  inlineTask: "synced",
  fork: "synced",
  // The Claude account is Hub-local (a token account id is unknown to the Side, "cli" would change its login).
  claude: "hub",
  history: "synced",
  jira: "synced",
  git: "synced",
  // The start options of this machine's claude-ui (a later manual start there would use them).
  launcher: "hub",
  // A Side gets only its own entries, without the Claude account (`sideSettings`).
  projects: "synced",
  // Project labels as is; `labels.sides` is keyed by Side id relative to the sender: a Side gets the Hub's entry for it as `local`, its other entries stay (`sideSettings`).
  labels: "synced",
  // The Hub's list; a Side has no sidebar.
  workspaces: "hub",
  // The command runs on the Hub's desktop only.
  editor: "hub",
  // Refused in a patch: written by `back.*` only.
  back: "hub",
  discussion: "hub",
  // Names the machine it is set on: never sent (`sideSettings` only clears a Hub value an older sync wrote on a Side).
  app: "hub",
};
/** The Claude account ids the overrides name (any Side). */
export const overrideAccounts = (overrides: Settings["projects"]["overrides"]): string[] => Object.values(overrides).flatMap((projects) => Object.values(projects).flatMap((o) => (o.account === undefined ? [] : [o.account])));
/** `overrides` without the Claude account `id` (a removed account), emptied entries pruned; undefined when none names it. */
export function withoutOverrideAccount(overrides: Settings["projects"]["overrides"], id: string): Settings["projects"]["overrides"] | undefined {
  if (!overrideAccounts(overrides).includes(id)) return undefined;
  return overridesMap(
    Object.fromEntries(Object.entries(overrides).map(([side, projects]) => [side, Object.fromEntries(Object.entries(projects).map(([cwd, o]) => [cwd, o.account === id ? { ...o, account: undefined } : o]))])),
    () => true,
  );
}
/**
 * The sections of `settings` the Side `sideId` gets (`SETTINGS_SCOPE` "synced"). Of `projects.overrides` it gets only its own
 * entries, as `local` (it reads its own as local), and never the Claude account (an account id is unknown there) or the Assistant access (the Hub Assistant's grant, not the Side's).
 * `labels.sides` is keyed by Side id relative to the daemon: the Hub's entry for the Side is sent as its `local`, only when the Hub has one;
 * the Side's other entries and its own `local` (without a Hub entry) are kept, so it is sent merged into the Side's `current` map, and not at all without `current`.
 * `app` is never sent: it names the machine it is set on.
 * `codexOn`: Codex is on at the Hub. Only a Side whose `current` settings have the switch gets it, and with it the engine `codex` where it is chosen; an older one
 * refuses the whole patch for a value it does not know, so it gets none. The path never goes. Commit messages and inline tasks learned Codex on their own: a Side gets
 * those values only when its settings (always complete) have the Codex model of that feature.
 * One-time cleanup of what an older sync wrote on the Side: with its `current` settings, an `app` equal to the Hub's custom `app` is reset,
 * and a `labels.sides.local` equal to the Hub's own `local` entry is removed (a Side never has the Hub's machine as itself). A value the Side's user set differs, so it stays.
 */
export function sideSettings(settings: Settings, sideId: string, current?: Pick<Settings, "app" | "labels"> & { codex?: Partial<Settings["codex"]>; git?: Partial<Settings["git"]>; inlineTask?: Partial<Settings["inlineTask"]> }, codexOn = false): SettingsPatch {
  const knowsCodex = current?.codex?.enabled !== undefined;
  const knowsCommit = knowsCodex && knowsCodexCommit(current);
  const knowsInline = current?.inlineTask?.codexModel !== undefined;
  const own = Object.hasOwn(settings.projects.overrides, sideId) ? settings.projects.overrides[sideId]! : {};
  const projects = Object.fromEntries(
    Object.entries(own)
      // An engine codex goes like the global one (below), with the model and effort picked for it.
      .map(([cwd, o]) => [cwd, pruneOverrides({ ...o, account: undefined, assistantAccess: undefined, ...(o.inlineTask && !knowsInline && { inlineTask: { ...o.inlineTask, codexModel: undefined } }), ...(o.engine === "codex" && !knowsCodex && { engine: undefined, model: undefined, effort: undefined }), ...(o.commitMessage && !knowsCommit && { commitMessage: withoutCodex(o.commitMessage, "engine", "codexModel") }) })] as const)
      .filter((e): e is [string, ProjectOverrides] => !!e[1]),
  );
  const patch: SettingsPatch = {
    ...Object.fromEntries(Object.entries(settings).filter(([section]) => SETTINGS_SCOPE[section as keyof Settings] === "synced")),
    projects: { overrides: Object.keys(projects).length ? { local: projects } : {} },
    labels: { projects: settings.labels.projects },
    ...(knowsCodex && { codex: { enabled: codexOn } }),
  };
  if (!knowsCodex && settings.sessions?.engine === "codex") patch.sessions = { defaultMode: settings.sessions.defaultMode, coldCacheCompact: settings.sessions.coldCacheCompact };
  if (settings.git && !knowsCommit) patch.git = withoutCodex(settings.git, "commitMessageEngine", "commitMessageCodexModel");
  if (settings.inlineTask && !knowsInline) patch.inlineTask = { enabled: settings.inlineTask.enabled, model: settings.inlineTask.model, openCodeModel: settings.inlineTask.openCodeModel };
  if (!current) return patch;
  const hubLocal = Object.hasOwn(settings.labels.sides, "local") ? settings.labels.sides.local : undefined;
  const hubFor = Object.hasOwn(settings.labels.sides, sideId) ? settings.labels.sides[sideId] : undefined;
  const sides = { ...current.labels.sides };
  if (hubLocal && same(sides.local, hubLocal)) delete sides.local;
  if (hubFor) sides.local = hubFor;
  if (!same(sides, current.labels.sides)) patch.labels = { projects: settings.labels.projects, sides };
  if ((settings.app.name || settings.app.icon) && same(current.app, settings.app)) patch.app = { ...DEFAULTS.app };
  return patch;
}
/** The daemon of `settings` can write commit messages with Codex. */
export const knowsCodexCommit = (settings: { git?: Partial<Settings["git"]> } | undefined) => settings?.git?.commitMessageCodexModel !== undefined;
/** The commit message settings `o` for a daemon that cannot. The Hub refuses Generate there while Codex is chosen (sides.ts). */
const withoutCodex = <T extends object>(o: T, engine: keyof T, model: keyof T): Partial<T> => ({ ...Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== model && !(k === engine && v === "codex"))) }) as Partial<T>;
const same = (a: unknown, b: unknown) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]) : isObj(a) ? JSON.stringify(a) === JSON.stringify(b) : a === b);
// Entries are replaced, never mutated: a shallow copy of a map is enough.
const copy = (v: unknown) => (Array.isArray(v) ? [...v] : isObj(v) ? { ...v } : v);
const checks = CHECKS as Record<string, Record<string, Check>>;
/** Own property only: "__proto__", "toString" and the like are never a section or field. */
const own = (o: Record<string, unknown>, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);

type Stored = Record<string, Record<string, unknown>>;
const defaults = DEFAULTS as unknown as Stored;

/**
 * The file keeps only valid known fields that differ from their default: a later default change applies to every install
 * that never chose the field, and an unknown or renamed key (`coordinatorAnswersPermissions`) is dropped on the next write.
 */
function parseStored(raw: unknown): Stored {
  const out: Stored = {};
  const root = isObj(raw) ? raw : {};
  for (const s of Object.keys(checks)) {
    const sec = own(root, s);
    if (!isObj(sec)) continue;
    for (const k of Object.keys(checks[s]!)) {
      const v = own(sec, k);
      const c = checks[s]![k]!;
      // `stored` keeps the usable part of a partly invalid value.
      const use = c.stored ? c.stored(v) : c.valid(v) ? v : undefined;
      if (use !== undefined && !same(use, defaults[s]![k])) (out[s] ??= {})[k] = copy(use);
    }
  }
  return out;
}

/** Every field valid or default; a hand-edited file of another shape gives the defaults. */
export function parseSettings(raw: unknown): Settings {
  const stored = parseStored(raw);
  return Object.fromEntries(Object.keys(checks).map((s) => [s, Object.fromEntries(Object.entries({ ...defaults[s], ...stored[s] }).map(([k, v]) => [k, copy(v)]))])) as unknown as Settings;
}

/**
 * Settings that were removed; their value is a constant in code now. A patch of one (an older hub's synced settings, a cached web bundle)
 * is accepted and never stored; a stored one is dropped on the next write.
 */
const REMOVED: Record<string, string[]> = {
  orchestration: ["coordinatorPermissions", "workerCapTotal", "maxDepth", "maxChildren", "stallMinutes", "keepWarmMinutes"],
  inlineTask: ["maxTurns"],
  git: ["repositoryScanMaxDepth", "detectSubmodulesLimit", "openRepositoryInParentFolders"],
};

/** The first problem of a patch (unknown section or field, wrong value), or undefined. */
export function checkPatch(patch: unknown): string | undefined {
  if (!isObj(patch)) return "patch must be an object";
  for (const s of Object.keys(patch)) {
    const sec = Object.hasOwn(checks, s) ? checks[s] : undefined;
    const v = patch[s];
    if (!sec || !isObj(v)) return `unknown setting ${s}`;
    for (const k of Object.keys(v)) {
      // Removed (GH-835, GH-1078): an older hub or cached web bundle may still send it; it is accepted and never stored.
      if (REMOVED[s]?.includes(k)) continue;
      const c = Object.hasOwn(sec, k) ? sec[k] : undefined;
      if (!c) return `unknown setting ${s}.${k}`;
      if (!(c.patch ?? c.valid)(v[k])) return c.problem?.(v[k]) ?? `${c.label} must be ${c.patchRule ?? c.rule}`;
    }
  }
}

/** Without `file` the settings live in memory only (tests). `set` throws when the patch is invalid or the save fails. */
export function createSettings({ file }: { file?: string } = {}) {
  const store = createJsonFile<Stored>(file, parseStored, "settings");
  return {
    /** The latest settings (re-read from the file); readers call it each time, so a change applies without a restart. */
    get: () => parseSettings(store.get()),
    /** Sets only the fields in `patch`: another daemon's change to other fields stays. */
    set(patch: SettingsPatch) {
      const problem = checkPatch(patch);
      if (problem) throw new Error(problem);
      // Only known keys, copied one by one: the patch object itself is never merged in.
      store.change((d) => {
        for (const s of Object.keys(checks)) {
          const sec = own(patch as Record<string, unknown>, s);
          if (!isObj(sec)) continue;
          for (const k of Object.keys(checks[s]!)) {
            if (!Object.hasOwn(sec, k)) continue;
            // A default value is not stored: the field follows the default again.
            const v = checks[s]![k]!.normalize ? checks[s]![k]!.normalize!(sec[k]) : sec[k];
            if (same(v, defaults[s]![k])) delete d[s]?.[k];
            else (d[s] ??= {})[k] = copy(v);
          }
        }
      });
      return parseSettings(store.get());
    },
    /**
     * Sets one Project's entry of `projects.overrides`, or removes it (`entry` null or empty), in one change() of the latest file: every other entry
     * stays, so two browsers saving different Projects both persist. Same rules as the whole-map patch. Throws when refused or the save fails.
     */
    setProject(side: string, cwd: string, entry: ProjectOverrides | null) {
      const problem = checkPatch({ projects: { overrides: { [side]: { [cwd]: entry ?? {} } } } });
      if (problem) throw new Error(problem);
      const pruned = entry && pruneOverrides(entry);
      store.change((d) => {
        // Maps: a Side or cwd named "__proto__" is a plain key.
        const current = overridesMap(isObj(d.projects?.overrides) ? d.projects!.overrides! : {}, () => true);
        const sides = new Map(Object.entries(current).map(([s, projects]) => [s, new Map(Object.entries(projects))] as const));
        const projects = sides.get(side) ?? new Map<string, ProjectOverrides>();
        if (pruned) projects.set(cwd, pruned);
        else projects.delete(cwd);
        if (projects.size) sides.set(side, projects);
        else sides.delete(side);
        if (sides.size > PROJECT_OVERRIDES_SIDES_MAX || projects.size > LABEL_ENTRIES_MAX) throw new Error(`${CHECKS.projects.overrides.label} must be ${CHECKS.projects.overrides.rule}`);
        if (sides.size) (d.projects ??= {}).overrides = Object.fromEntries([...sides].map(([s, p]) => [s, Object.fromEntries(p)]));
        else if (d.projects) {
          delete d.projects.overrides;
          if (!Object.keys(d.projects).length) delete d.projects;
        }
      });
      return parseSettings(store.get());
    },
    /**
     * Records the last choice of one Project (`projects.lastUsed`), in one change() of the latest file. The entry moves to the end, so the bound
     * drops the Projects (and Sides) not used for the longest time. Returns undefined when the entry is already stored as is (nothing written).
     * Throws when the entry is invalid or the save fails.
     */
    setLastUsed(side: string, cwd: string, entry: LastUsed) {
      if (!keyOk(side) || !keyOk(cwd) || !lastUsedOk(entry)) throw new Error(`${CHECKS.projects.lastUsed!.label} must be an Engine with an optional model and effort`);
      const value: LastUsed = { engine: entry.engine, ...(entry.model !== undefined && { model: entry.model }), ...(entry.effort !== undefined && { effort: entry.effort }) };
      const now = parseSettings(store.get()).projects.lastUsed ?? {};
      if (Object.hasOwn(now, side) && Object.hasOwn(now[side]!, cwd) && same(now[side]![cwd], value)) return undefined;
      store.change((d) => {
        // Maps: a Side or cwd named "__proto__" is a plain key; delete + set moves it to the end.
        const sides = new Map(Object.entries(lastUsedMap(d.projects?.lastUsed)).map(([s, p]) => [s, new Map(Object.entries(p))] as const));
        const projects = sides.get(side) ?? new Map<string, LastUsed>();
        projects.delete(cwd);
        projects.set(cwd, value);
        sides.delete(side);
        sides.set(side, projects);
        (d.projects ??= {}).lastUsed = lastUsedMap(Object.fromEntries([...sides].map(([s, p]) => [s, Object.fromEntries(p)])));
      });
      return parseSettings(store.get());
    },
    /** One change to the Back marks under the file's change(): `fn` edits the map in place. Throws when the save fails. */
    changeMarks(fn: (marks: Record<string, BackMark[]>) => void) {
      store.change((d) => {
        const marks = structuredClone((d.back?.marks ?? {}) as Record<string, BackMark[]>);
        fn(marks);
        if (Object.keys(marks).length) d.back = { marks };
        else delete d.back;
      });
    },
    /** One change to the Discussions under the file's change(): `fn` edits the map in place. Throws when the save fails. */
    changeDiscussions(fn: (byOwner: Record<string, Discussion[]>) => void) {
      store.change((d) => {
        const byOwner = structuredClone((d.discussion?.byOwner ?? {}) as Record<string, Discussion[]>);
        fn(byOwner);
        // One `active` Discussion per owner holds whatever the caller did: the map is read back through `stored`, which would otherwise have to demote it.
        const clean = sanitizeDiscussions(byOwner) ?? {};
        for (const k of Object.keys(byOwner)) delete byOwner[k];
        Object.assign(byOwner, clean);
        if (Object.keys(byOwner).length) d.discussion = { byOwner };
        else delete d.discussion;
      });
    },
  };
}

export type AppSettings = ReturnType<typeof createSettings>;
