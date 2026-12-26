// @module-tag user-visible contract
// Codex on a Side (docs/spec.md "Codex engine", "Sides"): the Side runs its own Codex with its own login; a real Hub and a real Side, each with its own fake.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createSides, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { codexPluginLimits } from "../src/codex-plugins.ts";
import { boot, script, until, type Line } from "./codex-boot.ts";

const SIDE = "wsl:Ubuntu";
type Daemon = Awaited<ReturnType<typeof boot>>;

function attach(side: Daemon): SideProcess {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  runSide({ ready: { schema: [1, 1], version: "1.0.0", startedBy: "attach" }, input: stdin, output: stdout, accept: side.daemon.accept, onEnd: () => exit.emit("exit", 0) });
  return { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) };
}
/** A Hub and the Side it started, both with Codex off. */
async function pair(env: Record<string, string> = {}, more: { script?: string } = {}) {
  const side = await boot({ codex: "switch", wsl: true, env, ...more });
  const sides = createSides({ targets: [wslSide("Ubuntu")], spawn: () => attach(side), onPush: () => {}, save: () => {}, posixLocal: true, codexRetryMs: 300 });
  const hub = await boot({ codex: "switch", sides, env: { FAKE_CODEX_CODE: "HUBS-0000" } });
  expect(await hub.request({ type: "side.start", side: SIDE })).toMatchObject({ type: "reply" });
  await hub.request({ type: "project.open", cwd: side.project, side: SIDE });
  const turn = async (enabled: boolean) => {
    expect(await hub.request({ type: "settings.set", patch: { codex: { enabled } } })).toMatchObject({ type: "reply" });
    await until(() => side.appSettings.get().codex.enabled === enabled);
  };
  return { side, sides, hub, turn };
}
const filesOf = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

describe.skipIf(process.platform === "win32")("Codex on a Side", () => {
  it("the Hub's switch turns it on and off there; a session runs on the Side's Codex, the Hub's starts nothing", async () => {
    const { side, sides, hub, turn } = await pair();
    const engines = async () => ((await hub.request({ type: "session.list" })).result.sideEngines[SIDE] as { engine: string }[]).map((e) => e.engine);
    try {
      expect.soft(await engines(), "off at first").not.toContain("codex");
      expect.soft(await hub.request({ type: "codex.status", side: SIDE }), "off: no status").toMatchObject({ code: "engine_off" });
      await turn(true);
      expect.soft(await engines(), "on").toContain("codex");
      const { result } = await hub.request({ type: "session.create", cwd: side.project, engine: "codex" });
      const id = result.session.id as string;
      await hub.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
      await hub.prompt(id, "hello");
      await hub.idle(id);
      expect.soft(side.sent("turn/start"), "the Side's Codex got the prompt").toHaveLength(1);
      await turn(false);
      expect.soft(await engines(), "off again").not.toContain("codex");
      expect.soft((await hub.list()).sessions.map((s) => s.id), "hidden").not.toContain(id);
      expect.soft(hub.log(), "the Hub's Codex").toEqual([]);
    } finally {
      sides.close();
    }
  });

  it("each machine has its own login: address, code and key of a sign-in reach the asking page and the Side's Codex only", async () => {
    const KEY = "sk-test-side-canary-0123456789";
    const CODE = "SIDE-7431";
    const printed: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...a) => void printed.push(a.map(String).join(" "))));
    const limits = { limitId: "codex", planType: "plus", primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: null }, secondary: null };
    const { side, sides, hub, turn } = await pair({ FAKE_CODEX_CODE: CODE, FAKE_CODEX_LIMITS: JSON.stringify([limits]), FAKE_CODEX_LOGINS: JSON.stringify([{ url: "https://auth.example.com/side-canary" }, {}]) });
    try {
      await turn(true);
      const other = await hub.connect();
      await other.request({ type: "session.list" });
      const direct = await side.connect();

      expect(await hub.request({ type: "codex.login", method: "browser", side: SIDE }), "no page that calls back to this machine").toMatchObject({ type: "error", code: "codex_login_remote" });
      const login = (await hub.request({ type: "codex.login", method: "device", side: SIDE })).result;
      expect(login).toMatchObject({ url: "https://auth.example.com/side-canary", code: CODE });
      const pushes = (got: unknown[]) => (got as any[]).filter((m) => /^(side\.)?codex\.account$/.test(m.type));
      const signedIn = { type: "side.codex.account", side: SIDE, account: { state: "chatgpt", email: "alice@example.com", plan: "plus" }, login: { id: login.loginId, ok: true } };
      await until(() => pushes(other.got).some((m) => m.login?.ok));
      expect(pushes(other.got), "every page learns the end").toContainEqual(signedIn);
      await until(() => (other.got as any[]).some((m) => /engine_usage$/.test(m.type) && m.usage));
      expect((other.got as any[]).filter((m) => /engine_usage$/.test(m.type) && m.usage), "the limits name the Side").toEqual([expect.objectContaining({ type: "side.engine_usage", side: SIDE, engine: "codex", usage: expect.objectContaining({ plan: "plus" }) })]);
      expect((await hub.request({ type: "codex.account" })).result, "the Hub's own login").toEqual({ account: { state: "stopped" } });
      expect((await hub.request({ type: "codex.account", side: SIDE })).result.account).toMatchObject({ state: "chatgpt" });

      expect((await hub.request({ type: "codex.logout", side: SIDE })).result.account).toEqual({ state: "signedOut" });
      expect((await hub.request({ type: "codex.login", method: "apiKey", key: KEY, side: SIDE })).result).toEqual({ account: { state: "apiKey" } });
      expect(side.sent("account/login/start").at(-1)).toEqual({ type: "apiKey", apiKey: KEY });
      expect(await hub.request({ type: "codex.login", method: "apiKey", key: KEY, side: "wsl:Gone" }), "a machine nobody knows").toMatchObject({ type: "error", code: "unknown_side" });

      const places: Record<string, string> = {
        console: printed.join("\n"),
        "another page of the Hub": JSON.stringify(other.got),
        "a page of the Side": JSON.stringify([side.inbox, direct.got]),
        "the asking page": JSON.stringify((hub.inbox as any[]).filter((m) => m.result?.loginId !== login.loginId)),
      };
      // The log of the Side's fake holds all it was told.
      for (const file of [hub, side].flatMap((d) => filesOf(d.root))) if (file !== join(side.root, "fake.log")) places[file] = readFileSync(file, "latin1");
      for (const [place, text] of Object.entries(places)) for (const secret of [KEY, CODE, "side-canary"]) expect.soft(text.includes(secret), `${secret} in ${place}`).toBe(false);
      expect(hub.sent("account/login/start"), "the Hub's Codex").toEqual([]);
    } finally {
      sides.close();
      for (const s of spies) s.mockRestore();
    }
  });

  it("the Hub's Codex off does not wait for a turn on the Side; the Side goes on until it ends", async () => {
    const { side, sides, hub, turn } = await pair({}, { script: script([], { open: true }) });
    try {
      await turn(true);
      const id = (await hub.request({ type: "session.create", cwd: side.project, engine: "codex" })).result.session.id as string;
      await hub.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
      await hub.prompt(id);
      await until(() => hub.state(id) === "running");
      expect(await hub.request({ type: "settings.set", patch: { codex: { enabled: false }, chat: { visualize: false } } })).toMatchObject({ type: "reply" });
      await until(() => !side.appSettings.get().chat.visualize);
      expect(side.appSettings.get().codex.enabled).toBe(true);
      expect(hub.state(id)).toBe("running");
      expect((await hub.list()).sessions.map((s) => s.id)).toContain(id);
    } finally {
      sides.close();
    }
  });

  it("a plugin download on the Side is not cut by the Hub's Codex off; the Side goes off when it is done", async () => {
    const root = mkdtempSync(join(tmpdir(), "cxp-"));
    const file = join(root, "plugins.json");
    writeFileSync(file, "{}");
    const { side, sides, hub, turn } = await pair({ FAKE_CODEX_PLUGINS: file });
    const { slowMs } = codexPluginLimits;
    codexPluginLimits.slowMs = 1500;
    try {
      await turn(true);
      const added = hub.request({ type: "marketplace.add", cwd: side.project, engine: "codex", source: "https://slow.example.com/x.git" });
      await until(() => side.sent("marketplace/add").length === 1);
      expect(await hub.request({ type: "settings.set", patch: { codex: { enabled: false }, chat: { visualize: false } } })).toMatchObject({ type: "reply" });
      await until(() => !side.appSettings.get().chat.visualize);
      expect(side.appSettings.get().codex.enabled).toBe(true);
      // The Side's user changes a setting meanwhile: the Hub sends only the switch again.
      side.appSettings.set({ chat: { visualize: true } });
      expect(await added, "it ended by its own limit").toMatchObject({ type: "error", code: "codex_failed" });
      await until(() => !side.appSettings.get().codex.enabled);
      expect(side.appSettings.get().chat.visualize).toBe(true);
    } finally {
      codexPluginLimits.slowMs = slowMs;
      sides.close();
      rmSync(root, { recursive: true });
    }
  });

  /** The Hub chose Codex with a model for commit messages, and a changed file is on the Side. */
  async function committing(...args: Parameters<typeof pair>) {
    const p = await pair(...args);
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: p.side.project });
    writeFileSync(join(p.side.project, "a.txt"), "changed line\n");
    const git = { commitMessageEngine: "codex", commitMessageCodexModel: "mock-code" };
    expect(await p.hub.request({ type: "settings.set", patch: { codex: { enabled: true }, git } })).toMatchObject({ type: "reply" });
    await until(() => p.side.appSettings.get().codex.enabled && p.side.appSettings.get().git.commitMessageCodexModel === "mock-code");
    return { ...p, generate: () => p.hub.request({ type: "git.commitMessage", cwd: p.side.project, project: p.side.project, side: SIDE, paths: ["a.txt"] }) };
  }
  const says: Line = { notify: true, method: "item/completed", params: { item: { type: "agentMessage", id: "m", text: "feat: from the Side", phase: "final_answer" } } };

  it("the Side's own Codex writes a commit message there, on the model of the Hub's settings, then on the one of the Project", async () => {
    const one = script([says]);
    const { side, sides, hub, generate } = await committing({}, { script: `${one},${one}` });
    try {
      expect(await generate()).toMatchObject({ type: "reply", result: { message: "feat: from the Side", engine: "codex" } });
      await hub.request({ type: "settings.set", patch: { projects: { overrides: { [SIDE]: { [side.project]: { commitMessage: { codexModel: "gateway-model" } } } } } } });
      await until(() => !!side.appSettings.get().projects.overrides.local?.[side.project]?.commitMessage);
      expect(await generate()).toMatchObject({ type: "reply" });
      expect(side.sent("thread/start").map((p) => p.model)).toEqual(["mock-code", "gateway-model"]);
      expect(hub.log(), "the Hub's Codex").toEqual([]);
    } finally {
      sides.close();
    }
  });

  it("a commit message that the Side's Codex cannot write fails with the name of the Side; no other engine or machine writes it", async () => {
    const { side, sides, hub, generate } = await committing({ FAKE_CODEX_PROVIDER: "openai", FAKE_CODEX_ACCOUNT: JSON.stringify({ account: null, requiresOpenaiAuth: true }) }, { script: script([says]) });
    try {
      expect(await generate()).toMatchObject({ type: "error", code: "codex_failed", message: expect.stringMatching(/^WSL: Ubuntu: Codex is not signed in/) });
      side.appSettings.set({ codex: { enabled: false } });
      expect(await generate()).toMatchObject({ type: "error", code: "engine_off", message: expect.stringMatching(/^WSL: Ubuntu: Codex is turned off/) });
      expect(side.sent("turn/start")).toEqual([]);
      expect(hub.log(), "the Hub's Codex").toEqual([]);
    } finally {
      sides.close();
    }
  });

  it("the Hub's Codex off does not cut a commit message on the Side; the Side goes off when it is stopped", async () => {
    const { side, sides, hub, generate } = await committing({}, { script: script([], { open: true }) });
    try {
      const pending = generate();
      await until(() => side.sent("turn/start").length === 1);
      expect(await hub.request({ type: "settings.set", patch: { codex: { enabled: false }, chat: { visualize: false } } })).toMatchObject({ type: "reply" });
      await until(() => !side.appSettings.get().chat.visualize);
      expect(side.appSettings.get().codex.enabled).toBe(true);
      expect(side.sent("turn/interrupt")).toEqual([]);
      await hub.request({ type: "git.commitMessageCancel", cwd: side.project, side: SIDE });
      expect(await pending).toMatchObject({ type: "error", code: "cancelled" });
      await until(() => !side.appSettings.get().codex.enabled);
    } finally {
      sides.close();
    }
  });
});
