// @module-tag user-visible
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createSecrets } from "../src/secrets.ts";
import { checkPatch, createSettings, DEFAULTS, parseSettings, sideSettings } from "../src/settings.ts";

const GIT = { autoRepositoryDetection: true, repositoryScanIgnoredFolders: ["node_modules"], scanRepositories: [], ignoredRepositories: [], detectSubmodules: true, ignoreSubmodules: false, commitMessageInstruction: "", commitMessageInstructions: {}, commitMessageWarm: false, commitMessageEngine: "claude", commitMessageModel: "haiku", commitMessageOpenCodeModel: "", commitMessageCodexModel: "" };
const file = () => join(mkdtempSync(join(tmpdir(), "settings-")), "settings.json");

it("defaults with no file: orchestration off, cap 4, coordinator does not answer permissions (the user opts in)", () => {
  expect(createSettings({ file: file() }).get()).toEqual({ orchestration: { enabled: false, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true }, sessions: { defaultMode: "auto", engine: "claude", coldCacheCompact: "always" }, opencode: { path: "", autoModel: "", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 }, codex: { path: "", enabled: false }, usageLimit: { autoContinue: true }, focus: { nextForYou: false }, notifications: { desktop: true }, power: { keepAwake: false }, performance: { monitor: true }, chrome: { enabled: false }, chat: { visualize: true }, terminalAccess: { enabled: true }, inlineTask: { enabled: true, model: "haiku", openCodeModel: "", codexModel: "" }, fork: { enabled: true }, claude: { account: "" }, history: { enabled: true, exclude: ["**/node_modules/**", "**/.git/**"] }, jira: { url: "", email: "", template: "{type}/{key}-{summary}", jql: "" }, git: GIT, launcher: DEFAULTS.launcher, labels: { projects: {}, sides: {} }, projects: { overrides: {}, lastUsed: {} }, editor: { command: "", name: "" }, back: { marks: {} }, discussion: { byOwner: {} }, app: { icon: "", name: "" }, workspaces: { list: [] } });
});

it("set persists; a new store (daemon process) reads the same values", () => {
  const f = file();
  createSettings({ file: f }).set({ orchestration: { enabled: true, workerCap: 7 } });
  expect(createSettings({ file: f }).get().orchestration).toEqual({ enabled: true, workerCap: 7, workerMode: "coordinator", workerNotifications: true, closeFinished: true });
});

it("a patch keeps another daemon's change to a different field", () => {
  const f = file();
  const a = createSettings({ file: f });
  const b = createSettings({ file: f });
  a.get();
  b.set({ orchestration: { enabled: true } });
  expect(a.set({ orchestration: { workerCap: 9 } }).orchestration).toMatchObject({ enabled: true, workerCap: 9 });
});

it("a corrupt file gives the defaults and is logged once", () => {
  const f = file();
  writeFileSync(f, "{nope");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const s = createSettings({ file: f });
  expect(s.get()).toEqual(DEFAULTS);
  s.get();
  expect(log).toHaveBeenCalledTimes(1);
  log.mockRestore();
});

it("an invalid hand-edited field falls back to its default, the valid ones stay; a stored removed coordinatorPermissions is dropped; a stored invalid workerMode falls back to coordinator", () => {
  {
    const f = file();
    writeFileSync(f, JSON.stringify({ orchestration: { enabled: true, workerCap: 99 } }));
    expect(createSettings({ file: f }).get().orchestration).toEqual({ enabled: true, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true });
  }
  {
    const f = file();
    writeFileSync(f, JSON.stringify({ orchestration: { coordinatorPermissions: true } }));
    expect(createSettings({ file: f }).get().orchestration).not.toHaveProperty("coordinatorPermissions");
    // A patch from an older hub or web bundle still carries the removed key: accepted, never stored.
    const s = createSettings({ file: f });
    expect(() => s.set({ orchestration: { enabled: true, coordinatorPermissions: true } as never })).not.toThrow();
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { enabled: true } });
  }
  {
    const f = file();
    writeFileSync(f, JSON.stringify({ orchestration: { enabled: true, workerMode: "bypassPermissions" } }));
    expect(createSettings({ file: f }).get().orchestration).toEqual({ enabled: true, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true });
  }
});

it("refuses a cap outside 1-20, a non-integer, an unknown field; nothing is written", () => {
  const f = file();
  const s = createSettings({ file: f });
  for (const workerCap of [0, 21, 2.5, "3"]) expect(() => s.set({ orchestration: { workerCap } as never })).toThrow("Maximum workers per tree must be a whole number from 1 to 20");
  expect(() => s.set({ orchestration: { nope: 1 } } as never)).toThrow(/orchestration.nope/);
  expect(() => s.set({ other: {} } as never)).toThrow(/unknown setting/);
  expect(() => readFileSync(f)).toThrow();
});

it("refuses __proto__ and inherited names as section or field; Object.prototype and the file stay unchanged", () => {
  const f = file();
  const s = createSettings({ file: f });
  s.set({ orchestration: { workerCap: 5 } });
  const before = readFileSync(f, "utf8");
  const polluted = JSON.parse('{"__proto__":{"x":1,"toString":1}}');
  for (const patch of [polluted, JSON.parse('{"orchestration":{"__proto__":{"x":1}}}'), { orchestration: { toString: 1 } }, { orchestration: { hasOwnProperty: true } }, { toString: {} }, { constructor: {} }])
    expect(() => s.set(patch as never)).toThrow();
  expect(({} as Record<string, unknown>).x).toBeUndefined();
  expect(typeof ({}).toString).toBe("function");
  expect(readFileSync(f, "utf8")).toBe(before);
});

it("an old file with coordinatorAnswersPermissions: true (saved before the field was a choice) reads as off; the old key goes on the next write", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ orchestration: { enabled: true, workerCap: 4, coordinatorAnswersPermissions: true } }));
  const s = createSettings({ file: f });
  expect(s.get().orchestration).toEqual({ enabled: true, workerCap: 4, workerMode: "coordinator", workerNotifications: true, closeFinished: true });
  // The stored default workerCap goes too: it follows a later default change.
  s.set({ orchestration: { enabled: true } });
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { enabled: true } });
});

it("an old file with removed tuning settings loads, drops them and never writes them back; a patch with them is accepted", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ orchestration: { enabled: true, maxDepth: 3, maxChildren: 9, stallMinutes: 5, keepWarmMinutes: 1, workerCapTotal: 7 }, inlineTask: { maxTurns: 5, model: "sonnet" }, git: { repositoryScanMaxDepth: 2, detectSubmodulesLimit: 3, openRepositoryInParentFolders: "never" }}));
  const s = createSettings({ file: f });
  const got = s.get() as unknown as Record<string, Record<string, unknown>>;
  expect(got.orchestration).toMatchObject({ enabled: true });
  for (const k of ["maxDepth", "maxChildren", "stallMinutes", "keepWarmMinutes", "workerCapTotal"]) expect(got.orchestration).not.toHaveProperty(k);
  expect(got.inlineTask).toMatchObject({ model: "sonnet" });
  expect(got.inlineTask).not.toHaveProperty("maxTurns");
  for (const k of ["repositoryScanMaxDepth", "detectSubmodulesLimit", "openRepositoryInParentFolders"]) expect(got.git).not.toHaveProperty(k);
  s.set({ app: { name: "Home" } });
  const disk = readFileSync(f, "utf8");
  for (const k of ["maxDepth", "maxChildren", "stallMinutes", "keepWarmMinutes", "workerCapTotal", "maxTurns", "repositoryScanMaxDepth", "detectSubmodulesLimit", "openRepositoryInParentFolders"]) expect(disk, k).not.toContain(k);
  expect(JSON.parse(disk)).toMatchObject({ orchestration: { enabled: true }, inlineTask: { model: "sonnet" }, app: { name: "Home" } });
  expect(checkPatch({ orchestration: { maxDepth: 3 } } as never)).toBeUndefined();
});

it("sessions.coldCacheCompact defaults to always, accepts always and never, refuses others", () => {
  const s = createSettings({ file: file() });
  expect(s.get().sessions.coldCacheCompact).toBe("always");
  for (const m of ["always", "never", "ask"] as const) expect(s.set({ sessions: { coldCacheCompact: m } }).sessions.coldCacheCompact).toBe(m);
  for (const bad of ["sometimes", "", 1, null]) expect(() => s.set({ sessions: { coldCacheCompact: bad as never } })).toThrow(/one of ask, always, never/);
});

it("workerMode defaults to coordinator, accepts the five values, refuses others with 'Worker mode must be one of ...'", { tags: ["regression"] }, () => {
  const f = file();
  const s = createSettings({ file: f });
  expect(s.get().orchestration.workerMode).toBe("coordinator");
  for (const m of ["coordinator", "default", "acceptEdits", "plan", "auto"] as const) expect(s.set({ orchestration: { workerMode: m } }).orchestration.workerMode).toBe(m);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { workerMode: "auto" } });
  for (const bad of ["bypassPermissions", "dontAsk", "", 1, null]) expect(() => s.set({ orchestration: { workerMode: bad as never } })).toThrow(/^Worker mode must be one of coordinator, default, acceptEdits, plan, auto$/);
  s.set({ orchestration: { workerMode: "coordinator", workerNotifications: true } });
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: {} });
});

it("the file keeps only fields that differ from their default", () => {
  const f = file();
  const s = createSettings({ file: f });
  s.set({ orchestration: { enabled: true, workerCap: 4, closeFinished: true } });
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { enabled: true } });
  s.set({ orchestration: { workerCap: 5 } });
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { enabled: true, workerCap: 5 } });
  s.set({ orchestration: { enabled: false } });
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ orchestration: { workerCap: 5 } });
});

it("focus.nextForYou defaults off, is saved when on, refuses a non-boolean; usageLimit.autoContinue defaults on, off is stored and read back, on is not stored, refuses a non-boolean", () => {
  {
    const f = file();
    const s = createSettings({ file: f });
    expect(s.get().focus).toEqual({ nextForYou: false });
    s.set({ focus: { nextForYou: true } });
    expect(createSettings({ file: f }).get().focus).toEqual({ nextForYou: true });
    expect(() => s.set({ focus: { nextForYou: "yes" as never } })).toThrow("Next for you suggestions on the Focus page must be on or off");
  }
  {
    const f = file();
    const s = createSettings({ file: f });
    expect(s.get().usageLimit).toEqual({ autoContinue: true });
    expect(s.set({ usageLimit: { autoContinue: false } }).usageLimit).toEqual({ autoContinue: false });
    expect(JSON.parse(readFileSync(f, "utf8")).usageLimit).toEqual({ autoContinue: false });
    expect(createSettings({ file: f }).get().usageLimit.autoContinue).toBe(false);
    s.set({ usageLimit: { autoContinue: true } });
    expect(JSON.parse(readFileSync(f, "utf8")).usageLimit?.autoContinue).toBeUndefined();
    expect(() => s.set({ usageLimit: { autoContinue: "yes" as never } })).toThrow("Continue automatically after a usage limit resets must be on or off");
  }
});

it("an install that saved nothing for autoContinue gets it on after the update (GH-524)", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ orchestration: { enabled: true } }));
  const g = createSettings({ file: f }).get();
  expect(g.usageLimit).toEqual({ autoContinue: true });
  expect(g.orchestration.enabled).toBe(true);
});

it("notifications.desktop is on by default, off is stored and read, true is not stored, a non-boolean in the file falls back (GH-158)", () => {
  const f = file();
  const s = createSettings({ file: f });
  expect(s.get().notifications).toEqual({ desktop: true });
  expect(s.set({ notifications: { desktop: false } }).notifications).toEqual({ desktop: false });
  expect(createSettings({ file: f }).get().notifications.desktop).toBe(false);
  s.set({ notifications: { desktop: true } });
  expect(JSON.parse(readFileSync(f, "utf8")).notifications?.desktop).toBeUndefined();
  writeFileSync(f, JSON.stringify({ notifications: { desktop: "no" } }));
  expect(createSettings({ file: f }).get().notifications.desktop).toBe(true);
});

// `seed`: a settings.json that holds another section only ("section absent" gets the default too); else no file at all.
it.each([
  ["performance", "monitor", "x", "Performance monitor must be on or off", false],
  ["chat", "visualize", "yes", "Inline visualizations must be on or off", true],
  ["terminalAccess", "enabled", 1, "Let sessions use open terminals must be on or off", false],
  ["fork", "enabled", 1, "Fork subagents must be on or off", false],
  ["terminalAccess", "enabled", 1, "Let sessions use open terminals must be on or off", true],
  ["fork", "enabled", 1, "Fork subagents must be on or off", true],
  ["performance", "monitor", "x", "Performance monitor must be on or off", true],
  ["chat", "visualize", "yes", "Inline visualizations must be on or off", false],
])("boolean setting %s.%s: default on, saved, a non-boolean is refused (seeded with another section: %s)", (section, key, bad, message, seed) => {
  const f = file();
  if (seed) writeFileSync(f, JSON.stringify({ chrome: { enabled: true } }));
  const s = createSettings({ file: f });
  expect(s.get()[section as "chat"]).toEqual({ [key]: true });
  expect(s.set({ [section]: { [key]: false } } as never)[section as "chat"]).toEqual({ [key]: false });
  expect(() => s.set({ [section]: { [key]: bad } } as never)).toThrow(message);
});

it("git arrays: default not stored, a changed array stored and read back, the default again removes it", () => {
  const f = file();
  const s = createSettings({ file: f });
  s.set({ git: { repositoryScanIgnoredFolders: ["node_modules"] } });
  expect(JSON.parse(readFileSync(f, "utf8")).git ?? {}).toEqual({});
  s.set({ git: { repositoryScanIgnoredFolders: ["node_modules", "dist"] } });
  expect(JSON.parse(readFileSync(f, "utf8")).git.repositoryScanIgnoredFolders).toEqual(["node_modules", "dist"]);
  expect(createSettings({ file: f }).get().git.repositoryScanIgnoredFolders).toEqual(["node_modules", "dist"]);
  s.set({ git: { repositoryScanIgnoredFolders: ["node_modules"] } });
  expect(JSON.parse(readFileSync(f, "utf8")).git).toEqual({});
  s.get().git.repositoryScanIgnoredFolders.push("x");
  expect(s.get().git.repositoryScanIgnoredFolders).toEqual(["node_modules"]);
  expect(DEFAULTS.git.repositoryScanIgnoredFolders).toEqual(["node_modules"]);
});

it("git arrays refuse more than 50 entries, an entry over 260 chars, NUL, a non-string, an empty entry", () => {
  const f = file();
  const s = createSettings({ file: f });
  const bad: unknown[] = [Array.from({ length: 51 }, (_, i) => `d${i}`), ["a".repeat(261)], ["a\0b"], [1], [""], "x"];
  for (const v of bad) expect(() => s.set({ git: { ignoredRepositories: v as never } })).toThrow("Ignored repositories must be");
  expect(() => readFileSync(f)).toThrow();
});

it("scanRepositories refuses absolute, .., .git and backslash-absolute entries", () => {
  const s = createSettings({ file: file() });
  for (const v of ["/x", "\\x", "C:\\x", "a/../b", "a/.git", ".GIT", "..", "."]) expect(() => s.set({ git: { scanRepositories: [v] } })).toThrow("Scan repositories must be");
  expect(s.set({ git: { scanRepositories: ["libs/a"] } }).git.scanRepositories).toEqual(["libs/a"]);
});

it("repositoryScanIgnoredFolders refuses a path, only a folder name", () => {
  const s = createSettings({ file: file() });
  expect(() => s.set({ git: { repositoryScanIgnoredFolders: ["a/b"] } })).toThrow("Repository scan ignored folders must be");
});

it("git scalars: detection values and booleans", () => {
  const s = createSettings({ file: file() });
  for (const git of [{ autoRepositoryDetection: "subFolders" }, { autoRepositoryDetection: false }, { ignoreSubmodules: true }, { detectSubmodules: false }]) expect(() => s.set({ git } as never)).not.toThrow();
  for (const git of [{ autoRepositoryDetection: "yes" }, { ignoreSubmodules: 1 }, { detectSubmodules: "on" }]) expect(() => s.set({ git } as never)).toThrow(/must be/);
});

it("a stored invalid git field falls back to its default", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ git: { autoRepositoryDetection: "yes", scanRepositories: ["/abs"], detectSubmodules: false } }));
  expect(createSettings({ file: f }).get().git).toEqual({ ...GIT, detectSubmodules: false });
});

it("Jira URL: a new value is https, or http only for localhost and 127.0.0.1; a stored non-local http stays (GH-451)", { tags: ["regression"] }, () => {
  const s = createSettings({ file: file() });
  const rule = "Jira URL must be empty or an https address without user name or password (http only for localhost or 127.0.0.1)";
  expect(checkPatch({ jira: { url: "http://jira.example.com" } })).toBe(rule);
  for (const url of ["https://jira.example.com/jira", "http://localhost:8080/jira", "http://127.0.0.1:9", ""]) expect(checkPatch({ jira: { url } })).toBeUndefined();
  expect(() => s.set({ jira: { url: "http://jira.example.com" } })).toThrow(rule);
  const f = file();
  writeFileSync(f, JSON.stringify({ jira: { url: "http://jira.example.com" } }));
  expect(createSettings({ file: f }).get().jira.url).toBe("http://jira.example.com");
});

const PNG = "data:image/png;base64,iVBORw0KGgo=";

it("labels: a valid map is saved, read back, and {} removes it from the file", () => {
  const f = file();
  const s = createSettings({ file: f });
  const projects = { "/work/app": { name: "App", icon: "🚀" }, "/work/img": { icon: PNG } };
  expect(s.set({ labels: { projects } }).labels).toEqual({ projects, sides: {} });
  expect(createSettings({ file: f }).get().labels.projects).toEqual(projects);
  s.set({ labels: { projects: {} } });
  expect(JSON.parse(readFileSync(f, "utf8")).labels?.projects).toBeUndefined();
});

it("labels: a machine name and emoji are saved per side id and read back; {} removes them", () => {
  const f = file();
  const s = createSettings({ file: f });
  const sides = { "ssh:box": { name: "Build box", icon: "🖥️" } };
  expect(s.set({ labels: { sides } }).labels).toEqual({ projects: {}, sides });
  expect(createSettings({ file: f }).get().labels.sides).toEqual(sides);
  s.set({ labels: { sides: {} } });
  expect(createSettings({ file: f }).get().labels.sides).toEqual({});
});

it("labels: invalid entries are refused", () => {
  const bad: unknown[] = [
    { "/a": { icon: "data:image/svg+xml;base64,PHN2Zz4=" } },
    { "/a": { icon: "data:image/png;base64,AAAA" + "A".repeat(32_000) } },
    { "/a": { name: "x".repeat(61) } },
    { "/a": { name: "   " } },
    { "/a": { name: "a\nb" } },
    { "/a": { icon: "a b" } },
    { "/a": { icon: "x".repeat(17) } },
    { "/a": { name: "ok", extra: 1 } },
    { "/a": {} },
    { "": { name: "ok" } },
    Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`/p${i}`, { name: "n" }])),
    [],
  ];
  const s = createSettings({ file: file() });
  for (const projects of bad) expect(() => s.set({ labels: { projects } as never })).toThrow(/Project names and icons must be/);
  expect(() => s.set({ labels: { sides: { local: { name: 1 } } } as never })).toThrow(/Machine names and icons must be/);
});

it("labels: a __proto__ key does not leak into other objects", () => {
  const f = file();
  writeFileSync(f, '{"labels":{"projects":{"__proto__":{"name":"x"}}}}');
  const s = createSettings({ file: f });
  expect(({} as Record<string, unknown>).name).toBeUndefined();
  expect(Object.keys(s.get().labels.projects)).toEqual(["__proto__"]);
  expect(({} as Record<string, unknown>).name).toBeUndefined();
});

it("labels: a hand-edited invalid map falls back to {}", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ labels: { projects: { "/a": { name: 5 } }, sides: { local: { name: "Mac" } } } }));
  expect(createSettings({ file: f }).get().labels).toEqual({ projects: {}, sides: { local: { name: "Mac" } } });
});

it("app icon: accepts the built-in icon, an emoji and a small raster data URL; stored and reset", () => {
  const f = file();
  const s = createSettings({ file: f });
  expect(s.get().app).toEqual({ icon: "", name: "" });
  for (const icon of ["🚀", "data:image/webp;base64,UklGRg==", PNG]) expect(s.set({ app: { icon } }).app.icon).toBe(icon);
  expect(createSettings({ file: f }).get().app.icon).toBe(PNG);
  s.set({ app: { icon: "" } });
  expect(JSON.parse(readFileSync(f, "utf8")).app?.icon).toBeUndefined();
});

it("app icon: refuses a too big image, another mime, a whitespace or long emoji and a non-string", () => {
  const s = createSettings({ file: file() });
  const bad = ["data:image/png;base64," + "A".repeat(300_000), "data:image/svg+xml;base64,PHN2Zz4=", "data:image/gif;base64,R0lGOD==", " ", "a b", "x".repeat(17), 5];
  for (const icon of bad) expect(() => s.set({ app: { icon: icon as never } })).toThrow(/App icon must be/);
});

it("app name: accepts the default and a label name; stored and reset", () => {
  const f = file();
  const s = createSettings({ file: f });
  for (const name of ["Work", "x".repeat(60), " Spaced ", ""]) expect(s.set({ app: { name } }).app.name).toBe(name);
  s.set({ app: { name: "Home" } });
  expect(createSettings({ file: f }).get().app).toEqual({ icon: "", name: "Home" });
});

it("app name: refuses only whitespace, a control character, a too long name and a non-string", () => {
  const s = createSettings({ file: file() });
  for (const name of [" ", "a\tb", "a\nb", "x".repeat(61), 5]) expect(() => s.set({ app: { name: name as never } })).toThrow(/App name must be/);
});

it("launcher defaults and validation; a file without launcher loads with defaults; a saved option is kept", () => {
  expect(parseSettings({}).launcher).toEqual(DEFAULTS.launcher);
  for (const port of [0, 70000]) expect(checkPatch({ launcher: { port } })).toBe("Port must be a whole number from 1 to 65535");
  expect(checkPatch({ launcher: { roots: ["rel/dir"] } })).toMatch(/^Roots must be/);
  expect(checkPatch({ launcher: { roots: [resolve("x")] } })).toBeUndefined();
  const f = file();
  writeFileSync(f, JSON.stringify({ orchestration: { enabled: true } }));
  const s = createSettings({ file: f });
  expect(s.get().launcher).toEqual(DEFAULTS.launcher);
  expect(s.set({ launcher: { port: 4999, lan: true } }).launcher).toEqual({ ...DEFAULTS.launcher, port: 4999, lan: true });
  expect(createSettings({ file: f }).get().launcher).toMatchObject({ port: 4999, lan: true });
});

it("commit message instructions: saved, read back, the default is not stored; bad values are refused", () => {
  const f = file();
  const s = createSettings({ file: f });
  expect(s.set({ git: { commitMessageInstruction: "Short.", commitMessageInstructions: { "/p": "Mine" } } }).git).toMatchObject({ commitMessageInstruction: "Short.", commitMessageInstructions: { "/p": "Mine" } });
  expect(createSettings({ file: f }).get().git.commitMessageInstructions).toEqual({ "/p": "Mine" });
  s.set({ git: { commitMessageInstruction: "", commitMessageInstructions: {} } });
  expect(JSON.parse(readFileSync(f, "utf8")).git ?? {}).toEqual({});
  expect(s.set({ git: { commitMessageInstruction: "x".repeat(4000) } }).git.commitMessageInstruction).toHaveLength(4000);
  for (const v of ["x".repeat(4001), "a\0b", 5]) expect(() => s.set({ git: { commitMessageInstruction: v as never } })).toThrow(/Commit message instruction must be/);
  const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`/p${i}`, "x"]));
  for (const m of [many, { "/p": "" }, { "/p": "x".repeat(4001) }, { "": "x" }, { "/p": "a\0" }, [] as never]) expect(() => s.set({ git: { commitMessageInstructions: m } })).toThrow(/Commit message instructions per project must be/);
});

it("history: enabled is a boolean, exclude a list of globs", () => {
  expect(checkPatch({ history: { enabled: false, exclude: ["**/dist/**"] } })).toBeUndefined();
  expect(checkPatch({ history: { enabled: "yes" } })).toMatch(/Local history must be/);
  expect(checkPatch({ history: { exclude: [""] } })).toMatch(/excluded paths must be/);
});

it("editor: defaults empty; accepts a command and a name; refuses newline, NUL, unbalanced quote, empty program, over 1024 (GH-646)", () => {
  const s = createSettings({ file: join(mkdtempSync(join(tmpdir(), "set-")), "s.json") });
  expect(s.get().editor).toEqual({ command: "", name: "" });
  expect(s.set({ editor: { command: '"C:\\Program Files\\S\\subl.exe" {path}', name: "Sublime" } }).editor).toEqual({ command: '"C:\\Program Files\\S\\subl.exe" {path}', name: "Sublime" });
  for (const command of ["a\nb", "a\rb", "a\0b", 'a "b', '""', "   ", "x".repeat(1025)]) expect(() => s.set({ editor: { command } })).toThrow(/^Editor command must be/);
  expect(() => s.set({ editor: { name: "a\nb" } })).toThrow(/^Editor name must be/);
  expect(s.set({ editor: { command: "" } }).editor.command).toBe("");
});

it("inlineTask defaults, saves and refuses bad values (GH-734)", () => {
  const s = createSettings({ file: file() });
  expect(s.get().inlineTask).toEqual({ enabled: true, model: "haiku", openCodeModel: "", codexModel: "" });
  expect(s.set({ inlineTask: { model: "sonnet", openCodeModel: "deepseek/flash", codexModel: "mock-code" } }).inlineTask).toEqual({ enabled: true, model: "sonnet", openCodeModel: "deepseek/flash", codexModel: "mock-code" });
  expect(() => s.set({ inlineTask: { model: "" } })).toThrow("Inline task model must be");
  expect(() => s.set({ inlineTask: { openCodeModel: "nomodel" } })).toThrow("Inline task OpenCode model must be");
  expect(() => s.set({ inlineTask: { codexModel: "two words" } })).toThrow("Inline task Codex model must be");
  expect(() => s.set({ inlineTask: { enabled: 1 as never } })).toThrow("Inline tasks must be on or off");
});

it("projects.overrides: a patch with an invalid override is refused with the field's message; valid ones are stored without empty entries", () => {
  const s = createSettings({ file: file() });
  const bad: [unknown, RegExp][] = [
    [{ local: { "/p": { engine: "gpt" } } }, /Project overrides must be/],
    [{ local: { "/p": { mode: "bypassPermissions" } } }, /Project overrides must be/],
    [{ local: { "/p": { jira: { url: "http://jira.example.com" } } } }, /Jira URL must be/],
    [{ local: { "/p": { jira: { url: "" } } } }, /Project overrides must be/],
    [{ local: { "/p": { unknown: 1 } } }, /Project overrides must be/],
    [{ local: { "/p": { history: { exclude: [] } } } }, /Project overrides must be/],
    [{ local: { "": { mode: "plan" } } }, /Project overrides must be/],
    [{ local: { "/p": { effort: "huge" } } }, /Project overrides must be/],
    [{ local: { "/p": { commitMessage: { engine: "gpt" } } } }, /Project overrides must be/],
    [{ local: { "/p": { commitMessage: { openCodeModel: "flash" } } } }, /Project overrides must be/],
    [{ local: { "/p": { commitMessage: { model: "" } } } }, /Project overrides must be/],
  ];
  for (const [overrides, message] of bad) expect(() => s.set({ projects: { overrides: overrides as never } })).toThrow(message);
  // A refused Jira URL says so (the https rule), not the whole-map rule.
  expect(() => s.set({ projects: { overrides: { local: { "/p": { jira: { url: "http://jira.example.com" } } } } } })).toThrow(/^Jira URL must be an https address/);
  expect(checkPatch({ projects: { overrides: { local: { "/p": { jira: { url: "https://user:pw@jira.example.com" } } } } } })).toMatch(/^Jira URL must be .*without user name or password/);
  expect(checkPatch({ projects: { overrides: { local: { "/p": { mode: "plan", jira: { url: "ftp://x" } } } } } })).toMatch(/^Jira URL must be/);
  const next = s.set({ projects: { overrides: { local: { "/p": { mode: "plan", account: "", history: { enabled: false } }, "/empty": { history: {} } }, "ssh:box": {} } } });
  expect(next.projects.overrides).toEqual({ local: { "/p": { mode: "plan", account: "", history: { enabled: false } } } });
  expect(s.set({ projects: { overrides: {} } }).projects.overrides).toEqual({});
});

it("projects.overrides: one invalid stored entry is dropped, the others stay", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ projects: { overrides: { local: { "/ok": { mode: "plan" }, "/bypass": { mode: "bypassPermissions" }, "/junk": "x", "/mixed": { engine: "nope", model: "m" }, "/http": { jira: { url: "http://jira.example.com" } } }, "ssh:box": { "/b": { effort: "high" } } } } }));
  const stored = createSettings({ file: f }).get();
  expect(stored.projects.overrides).toEqual({ local: { "/ok": { mode: "plan" } }, "ssh:box": { "/b": { effort: "high" } } });
  // What is kept is always a valid patch: a Hub sync and every later whole-map write pass.
  expect(checkPatch({ projects: { overrides: stored.projects.overrides } })).toBeUndefined();
  expect(checkPatch(sideSettings(stored, "ssh:box"))).toBeUndefined();
});

it("sideSettings: a Side gets only its own project overrides as local, never the Claude account, the Assistant access or another Side's entries (contract)", () => {
  const s = parseSettings({
    projects: {
      overrides: {
        local: { "/hub": { mode: "plan", account: "hub-token" } },
        "ssh:box": { "/box": { mode: "acceptEdits", account: "hub-token", assistantAccess: "full", history: { enabled: false } }, "/only-account": { account: "cli" }, "/only-access": { assistantAccess: "full" } },
        "wsl:Ubuntu": { "/wsl": { engine: "opencode" } },
      },
    },
  });
  const patch = sideSettings(s, "ssh:box") as { projects: unknown; claude?: unknown };
  expect(patch.projects).toEqual({ overrides: { local: { "/box": { mode: "acceptEdits", history: { enabled: false } } } } });
  expect(JSON.stringify(patch)).not.toMatch(/hub-token|"\/hub"|\/wsl|\/only-account|\/only-access|assistantAccess/);
  expect(patch.claude).toBeUndefined();
  expect(sideSettings(s, "docker:none")).toMatchObject({ projects: { overrides: {} } });
  expect(checkPatch(patch)).toBeUndefined();
});

it("sideSettings: a Side keeps its own app name and machine label across syncs; what an older sync wrote there is cleared once (GH-1248)", { tags: ["regression"] }, () => {
  const hub = parseSettings({
    app: { name: "Claude UI Win", icon: "🪟" },
    labels: { projects: { "/p": { name: "P" } }, sides: { local: { name: "Windows", icon: "🪟" }, "wsl:Ubuntu": { icon: "🐧" } } },
  });
  type Cur = NonNullable<Parameters<typeof sideSettings>[2]>;
  // Applies a patch the way the Side does: whole-map replace of `labels.sides`, `app` fields.
  const apply = (cur: Cur, patch: { app?: Partial<Cur["app"]>; labels?: { sides?: Cur["labels"]["sides"] } }): Cur => ({ app: { ...cur.app, ...patch.app }, labels: { ...cur.labels, ...(patch.labels?.sides && { sides: patch.labels.sides }) } });
  // The app name and icon are never sent, nor the Hub's own `local` label or another Side's entry.
  const first = sideSettings(hub, "ssh:box", { app: { name: "", icon: "" }, labels: { projects: {}, sides: {} } }) as { app?: unknown; labels: { projects: unknown; sides?: unknown } };
  expect(first.app).toBeUndefined();
  expect(first.labels).toEqual({ projects: { "/p": { name: "P" } } });
  expect(JSON.stringify(first)).not.toMatch(/Windows|Claude UI Win|🐧/);
  // The Side's user set a name and a local label: two syncs leave both.
  let side: Cur = { app: { name: "My Mac", icon: "" }, labels: { projects: {}, sides: { local: { name: "macOS" }, "ssh:other": { name: "O" } } } };
  for (let i = 0; i < 2; i++) {
    const patch = sideSettings(hub, "ssh:box", side) as { app?: unknown; labels: { sides?: unknown } };
    expect(patch.app).toBeUndefined();
    expect(patch.labels.sides).toBeUndefined();
    side = apply(side, patch as never);
  }
  expect(side.app).toEqual({ name: "My Mac", icon: "" });
  expect(side.labels.sides).toEqual({ local: { name: "macOS" }, "ssh:other": { name: "O" } });
  // What an older sync wrote (the Hub's app and its own `local` label): cleared by the first sync, nothing to do on the second.
  side = { app: { ...hub.app }, labels: { projects: {}, sides: { local: { ...hub.labels.sides.local }, "ssh:other": { name: "O" } } } };
  const cleanup = sideSettings(hub, "ssh:box", side) as { app?: unknown; labels: { sides?: unknown } };
  expect(cleanup.app).toEqual({ icon: "", name: "" });
  expect(cleanup.labels.sides).toEqual({ "ssh:other": { name: "O" } });
  side = apply(side, cleanup as never);
  const again = sideSettings(hub, "ssh:box", side) as { app?: unknown; labels: { sides?: unknown } };
  expect(again.app).toBeUndefined();
  expect(again.labels.sides).toBeUndefined();
  // The Hub's entry for the Side is its `local` (the other entries stay), and only when the Hub has one.
  const named = parseSettings({ labels: { sides: { "ssh:box": { name: "Mac" } } } });
  const withLabel = sideSettings(named, "ssh:box", side) as { labels: { sides?: unknown } };
  expect(withLabel.labels.sides).toEqual({ local: { name: "Mac" }, "ssh:other": { name: "O" } });
  expect(checkPatch(withLabel)).toBeUndefined();
  expect(checkPatch(cleanup)).toBeUndefined();
  // Without the Side's own settings (it did not answer): no map, no app, nothing that could replace the Side's own values.
  const blind = sideSettings(hub, "ssh:box") as { app?: unknown; labels: { sides?: unknown } };
  expect(blind.app).toBeUndefined();
  expect(blind.labels.sides).toBeUndefined();
});

it("sideSettings: a Side gets the Jira fields of its own Projects (not secret) and never a Jira token (contract)", () => {
  const s = parseSettings({
    jira: { url: "https://acme.atlassian.net", email: "ann@example.com" },
    projects: { overrides: { "ssh:box": { "/box": { jira: { url: "https://box.example.com", jql: "project = BOX" } } }, "wsl:Ubuntu": { "/wsl": { jira: { url: "https://wsl.example.com" } } } } },
  });
  const secrets = createSecrets();
  secrets.setJiraToken("tok-global-SECRET", "https://acme.atlassian.net", "https://acme.atlassian.net");
  secrets.setJiraToken("tok-box-SECRET", "https://box.example.com", "https://acme.atlassian.net");
  secrets.setJiraToken("tok-wsl-SECRET", "https://wsl.example.com", "https://acme.atlassian.net");
  const patch = sideSettings(s, "ssh:box") as { jira: unknown; projects: unknown };
  // Exactly the Side's own Project with its Jira fields, and exactly the global Jira fields: a field added to either reaches the Side only by a change here.
  expect(patch.projects).toEqual({ overrides: { local: { "/box": { jira: { url: "https://box.example.com", jql: "project = BOX" } } } } });
  expect(patch.jira).toEqual(s.jira);
  expect(Object.keys(patch.jira as object).sort()).toEqual(["email", "jql", "template", "url"]);
  // Tokens live in secrets.json only: no settings patch, whatever it holds, carries one.
  const text = JSON.stringify(patch);
  for (const token of secrets.values()) expect(text).not.toContain(token);
  expect(text).not.toMatch(/jiraToken|wsl\.example\.com/);
});

it("refuses a 201st Project of a Side and a 21st Side, a change of an existing Project still works at the limit", () => {
  const settings = createSettings();
  for (let i = 0; i < 200; i++) settings.setProject("local", `/p${i}`, { mode: "plan" });
  expect(() => settings.setProject("local", "/extra", { mode: "plan" })).toThrow(/at most/);
  expect(() => settings.setProject("local", "/p0", { mode: "auto" })).not.toThrow();
  expect(() => settings.setProject("local", "/p1", null)).not.toThrow();
  expect(() => settings.setProject("local", "/extra", { mode: "plan" })).not.toThrow();
  const sides = createSettings();
  for (let i = 0; i < 20; i++) sides.setProject(`ssh:h${i}`, "/p", { mode: "plan" });
  expect(() => sides.setProject("ssh:h20", "/p", { mode: "plan" })).toThrow(/at most/);
});

it("projects.lastUsed: written only by setLastUsed (a patch is refused), the least recently used Project and Side dropped at the bound", () => {
  const settings = createSettings();
  expect(checkPatch({ projects: { lastUsed: {} } })).toMatch(/recorded by the daemon/);
  for (let i = 0; i < 200; i++) settings.setLastUsed("local", `/p${i}`, { engine: "claude" });
  expect(settings.setLastUsed("local", "/p0", { engine: "claude" })).toBeUndefined(); // unchanged: nothing written
  settings.setLastUsed("local", "/p1", { engine: "opencode", model: "p/m", effort: "high" });
  settings.setLastUsed("local", "/extra", { engine: "claude" });
  const local = settings.get().projects.lastUsed!.local!;
  expect(Object.keys(local)).toHaveLength(200);
  expect(local["/p0"]).toBeUndefined();
  expect(local["/p1"]).toEqual({ engine: "opencode", model: "p/m", effort: "high" });
  expect(() => settings.setLastUsed("local", "/bad", { engine: "nope" as never })).toThrow();
  for (let i = 0; i < 21; i++) settings.setLastUsed(`ssh:h${i}`, "/p", { engine: "claude" });
  expect(Object.keys(settings.get().projects.lastUsed!)).toHaveLength(20);
  expect(settings.get().projects.lastUsed!.local).toBeUndefined();
  expect(sideSettings(settings.get(), "ssh:h20")).toMatchObject({ projects: { overrides: {} } });
  expect(JSON.stringify(sideSettings(settings.get(), "ssh:h20"))).not.toContain("lastUsed");
});

it("a key like __proto__ is a plain key", () => {
  const settings = createSettings();
  settings.setProject("__proto__", "__proto__", { mode: "plan" });
  expect(Object.getPrototypeOf(settings.get().projects.overrides)).toBe(Object.prototype);
  expect(({} as Record<string, unknown>).mode).toBeUndefined();
});

it("git commit message generator: engine, model and OpenCode model are validated; Project overrides take the same rules", () => {
  const s = createSettings({ file: file() });
  expect(() => s.set({ git: { commitMessageEngine: "gpt" as never } })).toThrow("Commit message generator engine must be");
  expect(() => s.set({ git: { commitMessageModel: "" } })).toThrow("Commit message generator model must be");
  expect(() => s.set({ git: { commitMessageOpenCodeModel: "flash" } })).toThrow("Commit message generator OpenCode model must be");
  const next = s.set({ git: { commitMessageEngine: "opencode", commitMessageModel: "sonnet", commitMessageOpenCodeModel: "deepseek/flash" }, projects: { overrides: { local: { "/p": { commitMessage: { engine: "claude", openCodeModel: "a/b" } } } } } });
  expect(next.git).toMatchObject({ commitMessageEngine: "opencode", commitMessageModel: "sonnet", commitMessageOpenCodeModel: "deepseek/flash" });
  expect(next.projects.overrides.local!["/p"]).toEqual({ commitMessage: { engine: "claude", openCodeModel: "a/b" } });
  expect(s.set({ git: { commitMessageOpenCodeModel: "" } }).git.commitMessageOpenCodeModel).toBe("");
});

it("opencode.autoModel (the Auto mode classifier model) saves provider/model or empty and refuses a bad value (GH-1195)", () => {
  const s = createSettings({ file: file() });
  expect(s.get().opencode.autoModel).toBe("");
  expect(s.set({ opencode: { autoModel: "deepseek/flash" } }).opencode).toEqual({ path: "", autoModel: "deepseek/flash", autoAllow: [], autoBlock: [], autoEnvironment: [], autoReplaceDefaults: false, autoSkipPermissions: [], autoOnlyPermissions: [], autoUnsure: "ask", autoModeLog: true, autoModeLogMaxMB: 20 });
  expect(s.set({ opencode: { autoModel: "" } }).opencode.autoModel).toBe("");
  expect(() => s.set({ opencode: { autoModel: "nope" } })).toThrow("Auto mode classifier model must be");
});

it("opencode Auto mode policy options save, and refuse rules that could fake a prompt section or a bad value (GH-1234)", () => {
  const s = createSettings({ file: file() });
  const next = s.set({ opencode: { autoAllow: ["Run local migrations"], autoBlock: ["Never touch billing"], autoEnvironment: ["registry.example.com"], autoReplaceDefaults: true, autoSkipPermissions: ["bash"], autoOnlyPermissions: ["edit", "bash"], autoUnsure: "block" } }).opencode;
  expect(next).toMatchObject({ autoAllow: ["Run local migrations"], autoBlock: ["Never touch billing"], autoReplaceDefaults: true, autoSkipPermissions: ["bash"], autoOnlyPermissions: ["edit", "bash"], autoUnsure: "block" });
  expect(() => s.set({ opencode: { autoAllow: ["one\n# Default block"] } })).toThrow("Auto mode allow rules must be");
  expect(() => s.set({ opencode: { autoBlock: Array.from({ length: 51 }, (_, i) => `r${i}`) } })).toThrow("Auto mode block rules must be");
  expect(() => s.set({ opencode: { autoEnvironment: ["x".repeat(1001)] } })).toThrow("Auto mode environment must be");
  expect(() => s.set({ opencode: { autoSkipPermissions: ["two words"] } })).toThrow("Auto mode never decides must be");
  expect(() => s.set({ opencode: { autoUnsure: "maybe" as never } })).toThrow("Auto mode when unsure must be");
  expect(s.get().opencode.autoUnsure).toBe("block");
});

it("opencode.autoModeLogMaxMB refuses 0, 1001 and 2.5; autoModeLog takes only a boolean", () => {
  const s = createSettings({ file: file() });
  for (const v of [0, 1001, 2.5]) expect(() => s.set({ opencode: { autoModeLogMaxMB: v } })).toThrow("Auto mode decision log size limit must be");
  expect(() => s.set({ opencode: { autoModeLog: "yes" as never } })).toThrow("Auto mode decision log must be");
  expect(s.set({ opencode: { autoModeLog: false, autoModeLogMaxMB: 1000 } }).opencode).toMatchObject({ autoModeLog: false, autoModeLogMaxMB: 1000 });
});

it("codex.path: empty or absolute; a Side gets neither it nor the default engine codex", () => {
  const s = createSettings({ file: file() });
  expect(s.set({ codex: { path: "/opt/codex" } }).codex.path).toBe("/opt/codex");
  expect(() => s.set({ codex: { path: "codex" } })).toThrow(/Codex binary path/);
  const side = sideSettings(s.set({ sessions: { engine: "codex" } }), "ssh:box") as Record<string, Record<string, unknown>>;
  expect(side.codex).toBeUndefined();
  expect(side.sessions).toEqual({ defaultMode: "auto", coldCacheCompact: "always" });
});

it("commit messages by Codex: the model has no spaces; a Side gets the engine and the model only when it knows them, global and of its Project (contract)", () => {
  const s = createSettings({ file: file() });
  for (const v of ["a b", "x\n", "x".repeat(201)]) expect(() => s.set({ git: { commitMessageCodexModel: v } }), v).toThrow("Commit message generator Codex model must be");
  const own = { commitMessage: { engine: "codex" as const, model: "opus", codexModel: "m" } };
  const all = s.set({ git: { commitMessageEngine: "codex", commitMessageCodexModel: "gpt-x" }, projects: { overrides: { "ssh:box": { "/p": own, "/q": { commitMessage: { engine: "codex", codexModel: "m" } }, "/r": { commitMessage: { engine: "opencode" } } } } } });
  expect(all.git).toMatchObject({ commitMessageEngine: "codex", commitMessageCodexModel: "gpt-x" });
  expect(all.projects.overrides["ssh:box"]!["/p"]).toEqual(own);
  const side = sideSettings(all, "ssh:box");
  expect(side.git).toMatchObject({ commitMessageModel: "haiku" });
  expect(side.projects).toEqual({ overrides: { local: { "/p": { commitMessage: { model: "opus" } }, "/r": { commitMessage: { engine: "opencode" } } } } });
  expect(JSON.stringify(side)).not.toMatch(/codex/i);
  const at = (codex: object, git: object) => sideSettings(all, "ssh:box", { app: all.app, labels: all.labels, codex, git }, true);
  const knows = at({ enabled: false }, { commitMessageCodexModel: "" });
  expect(knows.git).toEqual(all.git);
  expect(knows.projects).toEqual({ overrides: { local: all.projects.overrides["ssh:box"] } });
  expect(checkPatch(knows)).toBeUndefined();
  // A version with the switch of Codex, but without its commit messages: it would refuse the whole patch.
  const between = at({ enabled: false }, { commitMessageEngine: "claude" });
  expect(between).toMatchObject({ codex: { enabled: true } });
  expect([between.git, between.projects]).toEqual([side.git, side.projects]);
  expect(sideSettings(s.set({ git: { commitMessageEngine: "opencode" } }), "ssh:box").git).toMatchObject({ commitMessageEngine: "opencode" });
});

it("the Codex model of inline tasks is sent only to a Side that knows it: another one refuses the whole patch", () => {
  const s = createSettings({ file: file() });
  const all = s.set({ inlineTask: { codexModel: "m" }, projects: { overrides: { "ssh:box": { "/p": { inlineTask: { codexModel: "m", model: "sonnet" } }, "/q": { inlineTask: { codexModel: "m" } } } } } });
  // The Codex switch is no sign: a Side with it can be older than this field.
  for (const codex of [undefined, { enabled: false }]) {
    const side = sideSettings(all, "ssh:box", { app: all.app, labels: all.labels, codex }, true);
    expect(side.inlineTask).toEqual({ enabled: true, model: "haiku", openCodeModel: "" });
    expect(side.projects).toEqual({ overrides: { local: { "/p": { inlineTask: { model: "sonnet" } } } } });
  }
  const knows = sideSettings(all, "ssh:box", { app: all.app, labels: all.labels, inlineTask: { codexModel: "" } });
  expect([knows.inlineTask, knows.projects]).toEqual([all.inlineTask, { overrides: { local: all.projects.overrides["ssh:box"] } }]);
});

it("a Project override with engine codex is sent to a Side without its engine, model and effort", { tags: ["regression"] }, () => {
  const s = createSettings({ file: file() });
  const side = sideSettings(s.set({ projects: { overrides: { "ssh:box": { "/p": { engine: "codex", model: "m", effort: "high", mode: "plan" } }, local: {} } } }), "ssh:box");
  expect(side.projects).toEqual({ overrides: { local: { "/p": { mode: "plan" } } } });
});

it("workspaces: a valid list is saved and read back; a bad one is refused", () => {
  const f = file();
  const list = [{ id: "a1", name: "Backend", icon: "🛠️", projects: ["/work/api"] }, { id: "b2", name: "Web", projects: [] }];
  expect(createSettings({ file: f }).set({ workspaces: { list } }).workspaces.list).toEqual(list);
  expect(createSettings({ file: f }).get().workspaces.list).toEqual(list);
  const w = { id: "a", name: "A", projects: [] };
  const bad: unknown[] = [
    [w, { ...w, name: "B" }],
    [w, { ...w, id: "b", name: " a " }],
    [{ ...w, id: "all" }],
    [{ ...w, id: "a b" }],
    [{ ...w, icon: PNG }],
    [{ ...w, extra: 1 }],
    [{ ...w, projects: ["/x", "/x"] }],
    Array.from({ length: 51 }, (_, i) => ({ id: `w${i}`, name: `n${i}`, projects: [] })),
    {},
  ];
  const s = createSettings({ file: file() });
  for (const l of bad) expect(() => s.set({ workspaces: { list: l } as never })).toThrow(/Workspaces must be/);
});

it("codex.enabled is off with a file that lacks it and takes only true or false; a Side that knows the switch gets it with what needs it, an older one nothing of Codex", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ codex: { path: "" } }));
  const s = createSettings({ file: f });
  expect(s.get().codex).toEqual({ path: "", enabled: false });
  expect(() => s.set({ codex: { enabled: "yes" } } as never)).toThrow("Codex engine");
  s.set({ codex: { enabled: true } });
  expect(createSettings({ file: f }).get().codex.enabled).toBe(true);
  const own = { "/p": { engine: "codex", model: "m", effort: "high", mode: "plan" } } as const;
  const hub = s.set({ codex: { path: "/opt/codex" }, sessions: { engine: "codex" }, projects: { overrides: { "ssh:box": own } } });
  const side = (codex?: object) => sideSettings(hub, "ssh:box", { app: hub.app, labels: hub.labels, codex }, true);
  const patch = side({ path: "", enabled: false });
  expect(patch).toMatchObject({ codex: { enabled: true }, sessions: { engine: "codex" }, projects: { overrides: { local: own } } });
  expect(JSON.stringify(patch)).not.toContain("/opt/codex");
  expect(checkPatch(patch)).toBeUndefined();
  for (const older of [undefined, { path: "" }]) expect(JSON.stringify(side(older))).not.toContain("codex");
});
