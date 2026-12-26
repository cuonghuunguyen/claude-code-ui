// @module-tag user-visible
// @module-tag slow
// The switch of Codex (Settings `codex.enabled`, docs/spec.md "Codex engine"): off costs nothing, acts without a restart and deletes nothing.
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createCodexServer } from "../src/codex-server.ts";
import { alive, boot, script, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const OFF = "Codex is turned off in Settings › Engines.";
const refused = { type: "error", code: "engine_off", message: OFF };
const flip = (d: Daemon, enabled: boolean) => d.request({ type: "settings.set", patch: { codex: { enabled } } });
const saved = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"));
const threads = (d: Daemon) => JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8")).map((t: { id: string }) => t.id);
const codexRows = async (d: Daemon) => (await d.list()).sessions.filter((s) => s.engine === "codex");
const engines = async (d: Daemon) => (await d.list()).engines.map((e) => e.engine);
const ON = { settings: { codex: { enabled: true } } };

it("off: no row, no process, not even `codex --version`; each request says that it is off", async () => {
  const d = await boot({ codex: "switch" });
  expect(await engines(d)).toEqual(["claude", "opencode"]);
  for (const msg of [
    { type: "session.create", cwd: d.project, engine: "codex" },
    { type: "codex.status" },
    { type: "codex.account", start: true },
    { type: "codex.login", method: "device" },
    { type: "codex.logout" },
  ])
    expect(await d.request(msg)).toMatchObject(refused);
  expect(await d.request({ type: "models.list", engine: "codex" })).toMatchObject({ type: "error", message: OFF });
  // Also with Codex as the engine of new sessions.
  await d.request({ type: "settings.set", patch: { sessions: { engine: "codex" } } });
  await d.list();
  expect(d.log()).toEqual([]);
  expect((await d.request({ type: "settings.get" })).result.daemon.codexForced).toBeUndefined();
});

it("turns on and off without a restart; a session is hidden, not changed, and comes back with its name and model", async () => {
  const d = await boot({ codex: "switch", script: script([], { open: true }) });
  expect(await flip(d, true)).toMatchObject({ type: "reply" });
  await until(() => d.inbox.some((m) => m.type === "sessions.changed"));
  expect(await engines(d)).toContain("codex");
  const id = await d.session("acceptEdits");
  await d.request({ type: "session.setModel", sessionId: id, model: "mock-model" });
  await d.prompt(id);
  await until(() => d.state(id) === "running");

  expect(await flip(d, false)).toMatchObject({ type: "error", code: "codex_busy", message: "A Codex session is running. Stop it first." });
  expect(d.appSettings.get().codex.enabled).toBe(true);
  await d.request({ type: "session.interrupt", sessionId: id });
  await d.idle(id);
  expect(await d.request({ type: "session.rename", sessionId: id, title: "Kept" })).toMatchObject({ type: "reply" });
  expect(await codexRows(d)).toMatchObject([{ id }]);
  await until(() => d.inbox.filter((m) => m.type === "sessions.changed").length > 1);
  const before = saved(d)[id];
  expect(before).toMatchObject({ model: "mock-model", permissionMode: "acceptEdits" });

  expect(await flip(d, false)).toMatchObject({ type: "reply" });
  await until(() => !alive(d.servers()[0]!));
  const calls = d.log().length;
  for (let i = 0; i < 2; i++) expect(await codexRows(d)).toEqual([]);
  expect(await engines(d)).not.toContain("codex");
  for (const msg of [{ type: "session.prompt", text: "hi" }, { type: "session.bash", command: "ls" }, { type: "session.delete" }]) expect(await d.request({ sessionId: id, ...msg })).toMatchObject(refused);
  for (const msg of [{ type: "session.rename", title: "x" }, { type: "session.archive", archived: true }]) expect(await d.request({ sessionId: id, ...msg })).toMatchObject({ type: "error", message: OFF });
  expect(saved(d)[id]).toEqual(before);
  expect(threads(d)).toEqual([id]);
  expect(d.log()).toHaveLength(calls);

  await flip(d, true);
  // At once, also before Codex has answered.
  expect(await codexRows(d)).toMatchObject([{ id, title: "Kept", model: "mock-model", permissionMode: "acceptEdits" }]);
  await d.prompt(id, "again");
  await until(() => d.state(id) === "running");
  expect(d.sent("turn/start").at(-1)).toMatchObject({ threadId: id });
});

it("off after a restart: all that is saved of a session stays, also its links and its files; on again, it opens", async () => {
  const a = await boot({ codex: "switch", ...ON });
  const id = await a.session("plan");
  await a.prompt(id);
  await a.idle(id);
  await a.request({ type: "session.rename", sessionId: id, title: "Kept" });
  a.close();
  const file = join(a.root, "sessions.json");
  // Older than the grace period of the clean-up, with every link a Codex session can have.
  const entry = { ...saved(a)[id], saved: 1, coordinatorId: "00000000-0000-4000-8000-000000000001", name: "w1", watchedBy: "00000000-0000-4000-8000-000000000002", codexSubagents: { t1: { mode: "plan" } } };
  const aside = { ownerId: "00000000-0000-4000-8000-000000000003", saved: 1 };
  const ASIDE = "00000000-0000-7000-8000-0000000000aa";
  writeFileSync(file, JSON.stringify({ [id]: entry, [ASIDE]: aside }));
  const uploads = join(a.root, "uploads");
  mkdirSync(join(uploads, id), { recursive: true });
  utimesSync(join(uploads, id), 1, 1);

  const d = await boot({ codex: "switch", root: a.root, uploadDir: uploads });
  await d.list();
  await d.list();
  await new Promise((r) => setTimeout(r, 200));
  expect(saved(d)).toEqual({ [id]: entry, [ASIDE]: aside });
  expect(existsSync(join(uploads, id))).toBe(true);
  expect(threads(d)).toEqual([id]);
  // The page keeps the tab: `unknown_session` would close it.
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject(refused);
  expect(await d.request({ type: "session.delete", sessionId: id })).toMatchObject(refused);
  expect(d.log().filter((l) => l.argv).length).toBe(a.log().filter((l) => l.argv).length);

  await flip(d, true);
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply", result: { title: "Kept" } });
});

it("a message that waits stays with the reason and goes out when Codex is on again", async () => {
  const d = await boot({ codex: "switch", ...ON });
  const id = await d.session();
  await d.prompt(id);
  await d.idle(id);
  await flip(d, false);
  await d.request({ type: "session.enqueue", sessionId: id, text: "later" });
  const queue = () => d.events(id).filter((p) => p.type === "prompt_queue").at(-1)?.items;
  await until(() => queue()?.[0]?.error === OFF);
  await flip(d, true);
  await until(() => d.sent("turn/start").length === 2);
  expect(d.sent("turn/start")[1].input[0].text).toBe("later");
});

it("CLAUDE_UI_EXPERIMENTAL_CODEX=1 keeps Codex on, whatever the setting says, and Settings is told", async () => {
  const d = await boot();
  expect((await d.request({ type: "settings.get" })).result).toMatchObject({ settings: { codex: { enabled: false } }, daemon: { codexForced: true } });
  const id = await d.session();
  await flip(d, false);
  await d.prompt(id);
  await d.idle(id);
});

it("a Claude session whose id looks like one of Codex is Claude's while Codex is off", { tags: ["regression"] }, async () => {
  const id = "0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee";
  const d = await boot({ codex: "switch", transcripts: [id] });
  expect(await d.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 })).toMatchObject({ type: "reply", result: { session: { engine: "claude" } } });
});

it("the process does not start while Codex is off, whoever asks", { tags: ["contract"] }, async () => {
  let off = true;
  const s = createCodexServer({ path: () => "", command: [process.execPath, "-e", "process.exit(3)"], off: () => off });
  await expect(s.request("x", {})).rejects.toThrow(OFF);
  off = false;
  await expect(s.request("x", {})).rejects.toThrow("Codex did not start");
  await s.close();
});
