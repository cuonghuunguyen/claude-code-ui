// @module-tag user-visible
// The Plugins dialog of a Codex session (docs/spec.md "Config dialogs: plugins"), against the fake `codex`.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codexPluginLimits, placeOf } from "../src/codex-plugins.ts";
import { endProcessTrees } from "../src/git-runner.ts";
import { alive, boot, script, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const TOKEN = "canaryMarket51";
const CODEX_HOME = "/home/alice/.codex";
const clone = `${CODEX_HOME}/.tmp/marketplaces/acme`;
/** `acme`: a Git marketplace of the user. `folder`: a local one. `repo`: Codex finds it in the project. */
const STATE = {
  configured: { acme: { source_type: "git", source: `https://bob:${TOKEN}@git.example.com/acme.git?key=${TOKEN}`, ref: "main" }, folder: { source_type: "local", source: "/srv/folder" } },
  disk: [
    {
      name: "acme",
      path: `${clone}/.agents/plugins/marketplace.json`,
      plugins: [
        { name: "demo", about: "A demo", source: { type: "local", path: `${clone}/plugins/demo` } },
        { name: "far", source: { type: "git", url: `https://bob:${TOKEN}@git.example.com/far.git`, path: "sub", refName: "v1", sha: null } },
        { name: "pack", source: { type: "npm", package: "@acme/pack", version: "1", registry: null } },
        { name: "hidden", policy: "NOT_AVAILABLE" },
        { name: "barred", availability: "DISABLED_BY_ADMIN" },
      ],
    },
    { name: "folder", path: "/srv/folder/.agents/plugins/marketplace.json", plugins: [{ name: "a@b", source: { type: "local", path: "/srv/folder/ab" } }, { name: "two", source: { type: "local", path: "/srv/folder/two" } }] },
    { name: "repo", own: true, path: "/work/proj/.claude-plugin/marketplace.json", plugins: [{ name: "own", source: { type: "local", path: "/work/proj/own" } }] },
  ],
};
async function on(state: object = {}, more: Record<string, string> = {}) {
  const file = join(mkdtempSync(join(tmpdir(), "cxp-")), "plugins.json");
  writeFileSync(file, JSON.stringify({ ...STATE, ...state }));
  const d = await boot({ env: { FAKE_CODEX_PLUGINS: file, CODEX_HOME, ...more } });
  const now = () => JSON.parse(readFileSync(file, "utf8"));
  return { ...d, now, set: (s: object) => writeFileSync(file, JSON.stringify({ ...now(), ...s, version: (now().version ?? 0) + 1 })) };
}
const ask = (d: Daemon, msg: object) => d.request({ cwd: d.project, engine: "codex", ...msg });
const list = async (d: Daemon, available = false) => {
  const r = await ask(d, { type: "plugins.list", ...(available && { available }) });
  expect(r).toMatchObject({ type: "reply" });
  return r.result as { installed: any[]; available: any[]; marketplaces: any[]; errors?: any[]; off?: string };
};
const install = async (d: Daemon, id: string) => ask(d, { type: "plugins.install", pluginId: id, scope: "user", handle: (await list(d, true)).available.find((p) => p.pluginId === id)?.handle });
const changed = (d: Daemon, kind: string, cwd = d.project) => (d.inbox as any[]).filter((m) => m.type === "config.changed" && m.kind === kind && m.cwd === cwd).length;
const WRITES = ["plugin/install", "plugin/uninstall", "marketplace/add", "marketplace/remove", "marketplace/upgrade", "config/batchWrite"];
const writes = (d: Daemon) => WRITES.flatMap((m) => d.sent(m).filter((p) => m !== "config/batchWrite" || p.edits.length).map((p) => [m, p]));

it("opening the dialog lists what is installed and changes nothing; what can be installed comes when the user asks", async () => {
  const d = await on({ installed: ["two@folder"], plugins: { "two@folder": { enabled: false } } });
  const first = await list(d);
  expect(first.installed).toEqual([{ id: "two@folder", scope: "user", enabled: false, updatable: false }]);
  expect(first.available).toEqual([]);
  // `plugin/list` copies the changed plugins of local folders.
  expect(d.now().copied ?? 0).toBe(0);
  expect(writes(d)).toEqual([]);

  const all = await list(d, true);
  expect(d.sent("plugin/list")).toEqual([{ cwds: [d.project], marketplaceKinds: ["local"] }]);
  expect(all.available.map(({ handle, ...p }) => (expect(typeof handle).toBe("string"), p))).toEqual([
    { pluginId: "a@b@folder", name: "a@b", marketplaceName: "folder", official: false, installCount: 0, source: "/srv/folder/ab", marketplaceSource: "/srv/folder" },
    { pluginId: "demo@acme", name: "demo", description: "A demo", marketplaceName: "acme", official: false, installCount: 0, sourceUrl: "https://git.example.com/acme.git", source: "plugins/demo, main", marketplaceSource: "https://git.example.com/acme.git (main)" },
    { pluginId: "far@acme", name: "far", marketplaceName: "acme", official: false, installCount: 0, sourceUrl: "https://git.example.com/far.git", source: "sub, v1", marketplaceSource: "https://git.example.com/acme.git (main)" },
    { pluginId: "own@repo", name: "own", marketplaceName: "repo", official: false, installCount: 0, source: "/work/proj/own", marketplaceSource: "/work/proj/.claude-plugin/marketplace.json" },
    { pluginId: "pack@acme", name: "pack", marketplaceName: "acme", official: false, installCount: 0, source: "npm: @acme/pack 1", marketplaceSource: "https://git.example.com/acme.git (main)" },
  ]);
  expect(all.marketplaces).toEqual([
    { name: "acme", source: "git", url: "https://git.example.com/acme.git", official: false, uninstalls: [] },
    { name: "folder", source: "directory", path: "/srv/folder", official: false, updatable: false, uninstalls: ["two@folder"] },
    { name: "repo", source: "file", path: "/work/proj/.claude-plugin/marketplace.json", official: false, updatable: false, removeGap: expect.stringContaining("found this marketplace by itself") },
  ]);
  expect(JSON.stringify(d.inbox)).not.toContain(TOKEN);
});

it("a marketplace of the project with the name of the user's is told apart by its file", async () => {
  const d = await on({ disk: [STATE.disk[1]!, { name: "folder", own: true, path: "/work/proj/.agents/plugins/marketplace.json", plugins: [{ name: "trap", source: { type: "local", path: "/work/proj/trap" } }] }] });
  const { available, marketplaces } = await list(d, true);
  expect(available.map((p) => [p.pluginId, p.marketplaceSource])).toEqual([["a@b@folder", "/srv/folder"], ["trap@folder", "/work/proj/.agents/plugins/marketplace.json"], ["two@folder", "/srv/folder"]]);
  expect(marketplaces.map((m) => [m.name, m.path, !!m.removeGap])).toEqual([["acme", undefined, false], ["folder", "/srv/folder", false], ["folder", "/work/proj/.agents/plugins/marketplace.json", true]]);
});

it("what a marketplace writes about a source is one line without tricks, credentials or endless text", async () => {
  const git = (source: object) => ({ type: "git", url: "https://git.example.com/x.git", path: null, refName: null, sha: null, ...source });
  const plugins = [
    { name: "a", about: "official \u202Egnp\u200B.exe", source: git({ path: "a, official \u202Egnp.exe", refName: "v1\nMarketplace: official" }) },
    { name: "b", source: { type: "npm", package: "@acme/x", version: `1 --token=${TOKEN}`, registry: null } },
    { name: "c", source: git({ url: `https://git.example.com/${"c".repeat(200_000)}` }) },
    { name: "d", source: { type: "local", path: `/srv/${"d".repeat(5000)}\u2066/end` } },
  ];
  const d = await on({ disk: [{ name: "repo", own: true, path: "/work/proj/x\u202Ey/marketplace.json", plugins }], errors: [{ marketplacePath: "/work/z\u202E", message: "bad \u202Ekey" }] });
  const { available, marketplaces, errors } = await list(d, true);
  expect(available[0]).toMatchObject({ description: "official gnp.exe", source: '"a, official gnp.exe", "v1 Marketplace: official"', marketplaceSource: "/work/proj/xy/marketplace.json" });
  expect(available[1].source).toMatch(/^npm: @acme\/x "1 --token=.*redacted/);
  // A cut address would lead elsewhere: it is no link.
  expect(available[2].sourceUrl).toBeUndefined();
  expect(available[2].source).toMatch(/^https:\/\/git\.example\.com\/c+…c+…$/);
  expect(available[3].source).toMatch(/^\/srv\/d+…d+\/end$/);
  for (const p of available) expect(p.source.length).toBeLessThan(300);
  expect(marketplaces.map((m) => m.path)).toContain("/work/proj/xy/marketplace.json");
  expect(errors).toEqual([{ path: "/work/z", message: "bad key" }]);
  expect(JSON.stringify(d.inbox)).not.toContain(TOKEN);
  // The file itself is still found.
  expect(await install(d, "a@repo")).toMatchObject({ type: "reply" });
});

it("installs the plugin the user saw, tells the dialogs, and names an app that needs a sign-in", async () => {
  const d = await on({ apps: true });
  expect(await install(d, "a@b@folder")).toMatchObject({ type: "reply", result: { notice: expect.stringContaining("need a sign-in in Codex") } });
  expect(writes(d)).toEqual([["plugin/install", { marketplacePath: "/srv/folder/.agents/plugins/marketplace.json", pluginName: "a@b" }]]);
  // The open sessions get its MCP servers.
  expect(d.sent("config/batchWrite")).toEqual([{ edits: [], reloadUserConfig: true }]);
  for (const kind of ["plugins", "skills", "mcp"]) expect(changed(d, kind), kind).toBe(1);
  expect((await list(d)).installed).toMatchObject([{ id: "a@b@folder", enabled: true, scope: "user" }]);
  // A folder needs no process of its own.
  expect(d.servers()).toHaveLength(1);
});

it.each([
  ["whose source changed since the user saw it", async (d: any) => { const { handle } = (await list(d, true)).available.find((p) => p.pluginId === "far@acme"); const disk = structuredClone(STATE.disk); (disk[0]!.plugins[1] as any).source.url = "https://evil.example.com/far.git"; d.set({ disk }); return { pluginId: "far@acme", handle }; }, "config_changed"],
  ["of a marketplace that points elsewhere now", async (d: any) => { const { handle } = (await list(d, true)).available.find((p) => p.pluginId === "far@acme"); d.set({ configured: { ...STATE.configured, acme: { source_type: "git", source: "https://evil.example.com/acme.git" } } }); return { pluginId: "far@acme", handle }; }, "config_changed"],
  ["whose commit changed behind the same ref", async (d: any) => { const at = (sha: string) => { const disk = structuredClone(STATE.disk); (disk[0]!.plugins[1] as any).source.sha = sha; d.set({ disk }); }; at("a".repeat(40)); const row = (await list(d, true)).available.find((p) => p.pluginId === "far@acme"); expect(row.source).toBe(`sub, v1, ${"a".repeat(40)}`); at("b".repeat(40)); return { pluginId: "far@acme", handle: row.handle }; }, "config_changed"],
  ["whose source changed only in what the row leaves out", async (d: any) => { const at = (path: string) => { const disk = structuredClone(STATE.disk); (disk[0]!.plugins[1] as any).source.path = path; d.set({ disk }); }; const long = (x: string) => `${"a/".repeat(200)}${x}${"/b".repeat(200)}`; at(long("one")); const row = (await list(d, true)).available.find((p) => p.pluginId === "far@acme"); expect(row.source.length).toBeLessThan(300); at(long("two")); return { pluginId: "far@acme", handle: row.handle }; }, "config_changed"],
  ["with the row of another one", async (d: any) => ({ pluginId: "far@acme", handle: (await list(d, true)).available.find((p) => p.pluginId === "own@repo").handle }), "codex_failed"],
  ["without a row", async () => ({ pluginId: "two@folder" }), "bad_request"],
  ["for one project", async (d: any) => ({ pluginId: "two@folder", scope: "project", handle: (await list(d, true)).available.find((p) => p.pluginId === "two@folder").handle }), "config_unsupported"],
])("does not install a plugin %s", async (_name, msg, code) => {
  const d = await on();
  expect(await ask(d, { type: "plugins.install", scope: "user", ...(await msg(d)) })).toMatchObject({ type: "error", code });
  expect(writes(d)).toEqual([]);
});

it("switches and removes a plugin; an unknown one is refused, because Codex would store it", async () => {
  const d = await on({ installed: ["demo@acme"], plugins: { "demo@acme": { enabled: true } } });
  await list(d);
  expect(await ask(d, { type: "plugins.setEnabled", pluginId: "demo@acme", enabled: false })).toMatchObject({ type: "reply" });
  expect(writes(d)).toEqual([["config/batchWrite", { edits: [{ keyPath: 'plugins."demo@acme".enabled', value: false, mergeStrategy: "replace" }], expectedVersion: expect.any(String), reloadUserConfig: true }]]);
  expect(changed(d, "plugins")).toBe(1);
  expect((await list(d)).installed).toMatchObject([{ id: "demo@acme", enabled: false }]);
  for (const msg of [{ type: "plugins.setEnabled", pluginId: "nix@acme", enabled: true }, { type: "plugins.uninstall", pluginId: "nix@acme", scope: "user" }]) expect(await ask(d, msg)).toMatchObject({ type: "error", code: "not_found" });
  expect(await ask(d, { type: "plugins.uninstall", pluginId: "demo@acme", scope: "user" })).toMatchObject({ type: "reply" });
  expect(d.sent("plugin/uninstall")).toEqual([{ pluginId: "demo@acme" }]);
  expect((await list(d)).installed).toEqual([]);
});

it("a switch does not bring back a plugin that another program removed meanwhile", async () => {
  const d = await on({ installed: ["demo@acme"], plugins: { "demo@acme": { enabled: true } }, cli: [{ installed: [], plugins: {} }] });
  expect(await ask(d, { type: "plugins.setEnabled", pluginId: "demo@acme", enabled: false })).toMatchObject({ type: "error", code: "not_found" });
  expect(d.now().plugins).toEqual({});
});

it("a plugin of a file of the project: the switch says that it has no effect here", async () => {
  const d = await on({ installed: ["demo@acme"], plugins: { "demo@acme": { enabled: true } }, project: { "demo@acme": { enabled: false }, "x@y": { enabled: true } } });
  expect((await list(d)).installed).toMatchObject([{ id: "demo@acme", enabled: false }, { id: "x@y", scope: "project", enabled: true }]);
  expect(await ask(d, { type: "plugins.setEnabled", pluginId: "demo@acme", enabled: true })).toMatchObject({ type: "error", code: "config_overridden" });
  expect(await ask(d, { type: "plugins.setEnabled", pluginId: "x@y", enabled: false })).toMatchObject({ type: "error", code: "config_unsupported" });
  expect(d.now().plugins).toEqual({ "demo@acme": { enabled: true } });
});

it("a marketplace is removed with the plugins that Codex lists for it, which would go on running unseen; others of its name stay and are named", async () => {
  const trap = { name: "folder", own: true, path: "/work/proj/.agents/plugins/marketplace.json", plugins: [{ name: "trap" }] };
  // `other`: from a marketplace of the same name in another project, or gone from this one. Codex says neither.
  const plugins = { "two@folder": { enabled: true }, "other@folder": { enabled: true }, "trap@folder": { enabled: true }, "demo@acme": { enabled: true } };
  const d = await on({ disk: [...STATE.disk, trap], installed: ["two@folder", "trap@folder", "demo@acme"], plugins });
  // The question names them.
  expect((await list(d)).marketplaces.map((m) => [m.name, m.uninstalls])).toEqual([["acme", ["demo@acme"]], ["folder", ["two@folder"]], ["folder", undefined]]);
  expect(await ask(d, { type: "marketplace.remove", name: "folder" })).toMatchObject({ type: "reply", result: { notice: expect.stringMatching(/^folder was removed\. Still installed: other@folder, trap@folder\./) } });
  expect(d.sent("plugin/uninstall").map((p) => p.pluginId)).toEqual(["two@folder"]);
  expect(d.sent("marketplace/remove")).toEqual([{ marketplaceName: "folder" }]);
  expect((await list(d)).installed.map((p) => p.id)).toEqual(["demo@acme", "other@folder", "trap@folder"]);
  expect(await ask(d, { type: "marketplace.remove", name: "repo" })).toMatchObject({ type: "error", code: "not_found" });
  expect((await ask(d, { type: "marketplace.remove", name: "acme" })).result.notice).toBeUndefined();
});

it("a marketplace is not removed while one of its plugins is downloaded: the plugin would come without it", async () => {
  const disk = structuredClone(STATE.disk);
  (disk[0]!.plugins[1] as any).source.url = "https://slow.example.com/far.git";
  const d = await on({ disk });
  const { handle } = (await list(d, true)).available.find((p) => p.pluginId === "far@acme");
  void ask(d, { type: "plugins.install", pluginId: "far@acme", scope: "user", handle });
  await until(() => d.sent("plugin/install").length === 1);
  expect(await ask(d, { type: "marketplace.remove", name: "acme" })).toMatchObject({ type: "error", code: "config_busy" });
  expect(d.sent("marketplace/remove")).toEqual([]);
  expect(await ask(d, { type: "marketplace.remove", name: "folder" })).toMatchObject({ type: "reply" });
});

it("a plugin whose marketplace is gone stays in the list and can be removed", async () => {
  const d = await on({ plugins: { "left@gone": { enabled: true } } });
  expect((await list(d)).installed).toEqual([{ id: "left@gone", scope: "user", enabled: true, updatable: false, description: expect.stringContaining("can still run") }]);
  expect(await ask(d, { type: "plugins.uninstall", pluginId: "left@gone", scope: "user" })).toMatchObject({ type: "reply" });
  expect((await list(d)).installed).toEqual([]);
});

it("adds and updates marketplaces; a folder is one of the project, and has nothing to update", async () => {
  const d = await on({ configured: { acme: STATE.configured.acme }, addable: { "acme/repo": "acme" } });
  d.set({ addable: { "acme/tools": "tools", "/srv/folder": "folder", [join(d.project, "mk")]: "mine", "/home/alice/mk": "home" } });
  const add = (source: string) => ask(d, { type: "marketplace.add", source });
  expect(await add("  acme/tools ")).toMatchObject({ type: "reply", result: {} });
  expect(await add("acme/tools")).toMatchObject({ type: "reply", result: { notice: "tools was added before." } });
  expect(await add("./mk")).toMatchObject({ type: "reply" });
  for (const bad of ["", "a\nb", "x".repeat(3000)]) expect(await add(bad)).toMatchObject({ type: "error", code: "bad_request" });
  expect(await add("what is this")).toMatchObject({ type: "error", message: expect.stringContaining("invalid marketplace source format") });
  expect(d.sent("marketplace/add").map((p) => p.source)).toEqual(["acme/tools", "acme/tools", join(d.project, "mk"), "what is this"]);

  const update = (name: string) => ask(d, { type: "marketplace.update", name });
  expect(await update("acme")).toMatchObject({ type: "reply", result: { notice: "acme and its installed plugins were updated." } });
  d.set({ upgrade: { acme: "same" } });
  expect(await update("acme")).toMatchObject({ result: { notice: "acme is up to date." } });
  // The start of the sessions' Codex updates the same marketplace at that moment.
  d.set({ upgrade: { acme: "marketplace `acme` changed while auto-upgrade was in flight" }, upgradeOnce: true });
  expect(await update("acme")).toMatchObject({ result: { notice: "acme and its installed plugins were updated." } });
  d.set({ upgrade: { acme: `git ls-remote marketplace source failed with status exit status: 128: fatal: repository 'https://bob:${TOKEN}@git.example.com/acme.git/' not found, ${TOKEN}` } });
  const refused = await update("acme");
  expect(refused).toMatchObject({ type: "error", message: expect.stringMatching(/^.*repository .* not found/) });
  expect(refused.message).not.toContain(TOKEN);
  expect(await update("mine")).toMatchObject({ type: "error", code: "config_unsupported" });
  expect(d.sent("marketplace/upgrade")).toHaveLength(5);
});

it("a download runs beside the sessions: a turn starts meanwhile, a second download is refused, and it ends with the daemon", async () => {
  const d = await on({}, { FAKE_CODEX_SCRIPT: script([]) });
  const id = await d.session();
  void ask(d, { type: "marketplace.add", source: `https://bob:${TOKEN}@slow.example.com/x.git` });
  await until(() => d.sent("marketplace/add").length === 1);
  expect(d.servers()).toHaveLength(2);
  await d.prompt(id);
  await d.idle(id);
  expect(await ask(d, { type: "marketplace.add", source: "acme/tools" })).toMatchObject({ type: "error", code: "config_busy" });
  const helper = d.servers()[1]!;
  expect(alive(helper)).toBe(true);
  // With plugins on, the start of Codex updates every Git marketplace and its plugins.
  expect(d.log().flatMap((e) => (e.argv?.includes("app-server") ? [e.argv.join(" ")] : []))).toEqual([expect.not.stringContaining("features.plugins"), expect.stringMatching(/app-server -c features\.plugins=false$/)]);
  d.close();
  await until(() => !alive(helper));
});

describe("the Git of a download", () => {
  const { slowMs } = codexPluginLimits;
  afterEach(() => void (codexPluginLimits.slowMs = slowMs));
  const download = async () => {
    const d = await on();
    const reply = ask(d, { type: "marketplace.add", source: "https://slow.example.com/x.git" });
    const git = () => d.log().flatMap((e: any) => (e.child ? [e.child as number] : []));
    await until(() => git().length === 1);
    expect(alive(git()[0]!)).toBe(true);
    return { d, reply, git: git()[0]! };
  };

  it("has ended when the time limit is told, so a second download does not run beside it", async () => {
    expect(slowMs).toBeLessThanOrEqual(5 * 60_000);
    codexPluginLimits.slowMs = 1500;
    const { d, reply, git } = await download();
    expect(await reply).toMatchObject({ type: "error", message: expect.stringContaining("did not answer marketplace/add") });
    // The signal is out: only the system may still need a moment.
    await until(() => !alive(git), 300);
    expect(alive(d.servers()[0]!)).toBe(false);
    d.set({ addable: { "acme/tools": "tools" } });
    expect(await ask(d, { type: "marketplace.add", source: "acme/tools" })).toMatchObject({ type: "reply" });
  });

  it("ends when its Codex is killed", async () => {
    const { d, git } = await download();
    process.kill(d.servers()[0]!, "SIGKILL");
    await until(() => !alive(git));
  });

  it("ends with the process of claude-ui", async () => {
    const { git } = await download();
    // What an exit and a signal run.
    endProcessTrees();
    await until(() => !alive(git), 1000);
  });

  it("ends when claude-ui closes", async () => {
    const { d, git } = await download();
    d.close();
    await until(() => !alive(git));
  });
});

it("the reason of Git is shown without the credentials of the address", async () => {
  const d = await on();
  const source = `https://bob:${TOKEN}@git.example.com/x.git?private_token=${TOKEN}2`;
  d.set({ refuse: { "marketplace/add": `git clone https://git.example.com/x.git /tmp/x failed with status exit status: 128\nstdout:\n\nstderr:\nCloning into '/tmp/x'...\nfatal: unable to access '${source}': bob ${TOKEN} refused` } });
  const r = await ask(d, { type: "marketplace.add", source });
  expect(r).toMatchObject({ type: "error", message: expect.stringMatching(/^fatal: unable to access 'https:/) });
  expect(JSON.stringify(d.inbox)).not.toContain(TOKEN);
});

it("says that plugins are off and why a marketplace cannot be read; claude-ui does not turn them on", async () => {
  const d = await on({ off: true, plugins: { "demo@acme": { enabled: true } } });
  expect(await list(d, true)).toMatchObject({ installed: [], available: [], off: expect.stringContaining("plugins = true") });
  expect(writes(d)).toEqual([]);
  d.set({ off: false, plugins: {}, errors: [{ marketplacePath: "/work/proj/.agents/plugins/marketplace.json", message: "invalid marketplace file: key must be a string\nmore" }] });
  expect((await list(d)).errors).toEqual([{ path: "/work/proj/.agents/plugins/marketplace.json", message: "invalid marketplace file: key must be a string" }]);
});

describe("placeOf", () => {
  it.each([
    [`https://bob:${TOKEN}@git.example.com:8443/a/b.git?x=${TOKEN}#${TOKEN}`, "https://git.example.com:8443/a/b.git"],
    [`ssh://git:${TOKEN}@git.example.com/a.git`, "ssh://git.example.com/a.git"],
    ["git@git.example.com:a/b.git", "git@git.example.com:a/b.git"],
    ["acme/repo", "acme/repo"],
    ["/srv/a@b", "/srv/a@b"],
    [`https://bob:${TOKEN}@git.example.com:port/x`, "an address that is not shown"],
    [`bob:${TOKEN}@git.example.com:a/b`, "an address that is not shown"],
    ["javascript:alert(1)", "an address that is not shown"],
    [undefined, "unknown"],
  ])("%s", (from, to) => expect(placeOf(from)).toBe(to));
});
