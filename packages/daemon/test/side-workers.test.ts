// @module-tag user-visible
// GH-575: a Hub's coordinator starts and drives workers that run on a Side. A real Hub daemon and a real Side daemon (in process, no WSL or
// Docker, so it runs on Windows too) joined by createSides; the Side's CLI is a fake. No browser is connected unless a test opens one.
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { TOKEN_PROTOCOL_PREFIX, WS_PROTOCOL, type PushPayload, type ServerMessage } from "@claude-ui/protocol";
import { checkRemoteWorker } from "../src/orchestration.ts";
import { createProjects } from "../src/projects.ts";
import { createDaemon } from "../src/server.ts";
import { createSettings } from "../src/settings.ts";
import { createSides, forwardSidePush, runSide, wslSide, type SideProcess } from "../src/sides.ts";
import { models } from "./fake-query.ts";
import { claudeUi } from "./side-hub-harness.ts";

const dir = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const webRoot = dir("sw-web-");
writeFileSync(join(webRoot, "index.html"), "<h1>app</h1>");
const sideRoot = dir("sw-side-");
const hubRoot = dir("sw-hub-");
const cfg = dir("sw-cfg-");
const token = "t0ken-for-tests_abcdefghijklmnopqrstuvwxyz0";
const history = { listSessions: (async () => []) as never, getSessionInfo: (async () => undefined) as never, getSessionMessages: (async () => []) as never };

const repo = join(sideRoot, "app");
mkdirSync(repo);
execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
for (const m of ["one", "two"]) execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", m], { cwd: repo });

/** One query() of a worker CLI on the Side. */
type Run = { options: Options; texts: string[] };
const runs: Run[] = [];
/** The Side's fake CLI: "perm" asks a permission request and waits for the answer; "hold" ends its turn with the next prompt; any other text replies "done: <text>". */
function workerQuery({ prompt, options = {} }: { prompt: AsyncIterable<SDKUserMessage>; options?: Options }) {
  const run: Run = { options, texts: [] };
  runs.push(run);
  const sid = options.sessionId ?? options.resume ?? "x";
  const out: SDKMessage[] = [];
  let wake = () => {};
  const emit = (m: unknown) => (out.push(m as SDKMessage), wake());
  const reply = (text: string) => emit({ type: "assistant", uuid: randomUUID(), session_id: sid, parent_tool_use_id: null, message: { id: `msg_${randomUUID()}`, role: "assistant", content: [{ type: "text", text }] } });
  const result = () => emit({ type: "result", subtype: "success", uuid: randomUUID(), session_id: sid, is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: [], result: "" });
  let held: ((text: string) => void) | undefined;
  const turn = async (text: string) => {
    if (text === "perm") {
      const toolUseID = randomUUID();
      emit({ type: "assistant", uuid: randomUUID(), session_id: sid, parent_tool_use_id: null, message: { id: `msg_${toolUseID}`, role: "assistant", content: [{ type: "tool_use", id: toolUseID, name: "Bash", input: { command: "ls" } }] } });
      const r = await options.canUseTool!("Bash", { command: "ls" }, { signal: new AbortController().signal, suggestions: [], toolUseID, requestId: randomUUID() });
      reply(`perm: ${r!.behavior}`);
    } else if (text === "slow") {
      await new Promise((r) => setTimeout(r, 700));
      reply("done: slow");
    } else if (text === "hold") {
      reply("holding");
      reply(`released by ${await new Promise<string>((r) => (held = r))}`);
    } else reply(`done: ${text}`);
    result();
  };
  void (async () => {
    let busy: Promise<void> | undefined;
    for await (const m of prompt) {
      const text = m.message.content as string;
      run.texts.push(text);
      emit({ ...m, session_id: sid, isReplay: true });
      if (held) {
        const h = held;
        held = undefined;
        h(text);
        continue;
      }
      await busy;
      busy = turn(text);
    }
  })();
  const q = (async function* () {
    for (;;) {
      while (out.length) yield out.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  })();
  return Object.assign(q, {
    supportedCommands: async () => [],
    supportedAgents: async () => ["claude", "orchestration:implementer"].map((name) => ({ name, description: name })),
    supportedModels: async () => models,
    setPermissionMode: async () => {},
    interrupt: async () => {
      const h = held;
      held = undefined;
      h?.("interrupt");
      return { still_queued: [] };
    },
    close: () => void q.return(undefined as never),
  });
}

const sideSettings = createSettings({ file: join(cfg, "side-settings.json") });
sideSettings.set({ orchestration: { enabled: true, closeFinished: true }, terminalAccess: { enabled: false }, inlineTask: { enabled: false }, fork: { enabled: false } });
const sideLinks = join(cfg, "side-sessions.json");
const sideProjects = createProjects();
sideProjects.open(repo);
const makeSide = () =>
  createDaemon({ webRoot, token: "", roots: [sideRoot], appSettings: sideSettings, query: workerQuery as never, projects: sideProjects, settingsFile: sideLinks, history, listCache: false, modelListWaitMs: 0, push: { publicKey: "", subscribe: () => false, send: async (p: PushPayload) => hostPush(p) } });
let side = makeSide();
let hostPush: (p: PushPayload) => void = () => {};
const spawnSide = async (): Promise<SideProcess> => {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const exit = new EventEmitter();
  const running = runSide({ ready: { schema: [1, 1], version: "1.0.0" }, input: stdin, output: stdout, accept: side.accept, onEnd: () => exit.emit("exit", 0) });
  hostPush = running.push;
  stdin.on("data", (d) => {
    for (const [, type] of String(d).matchAll(/"m":\{[^{}]*?"type":"([\w.]+)"/g)) {
      hubSent.push(type!);
      if (type === onHubSends?.type) onHubSends!.then();
    }
  });
  return (pipe = { stdin, stdout, stderr: new PassThrough(), kill: () => stdin.end(), on: (e, l) => exit.on(e, l) });
};
/** The types of the requests that the Hub sent the Side. */
const hubSent: string[] = [];
/** Runs when the Hub sends the Side a request of this type. */
let onHubSends: { type: string; then: () => void } | undefined;
/** The pipe of the Side's current process: killing it is a pipe drop (the Side's daemon keeps running, as an SSH Side does). */
let pipe: SideProcess;
const hubPushes: PushPayload[] = [];
const hub = createSides({ targets: [wslSide("Ubuntu")], spawn: spawnSide, onPush: forwardSidePush({ send: async (p) => void hubPushes.push(p) }), posixLocal: true });
const midCoordinator = randomUUID();
// A second Hub coordinator that is itself a worker of a root coordinator (depth 1): its workers on the Side are at depth 2.
const scheduledCoordinator = randomUUID();
writeFileSync(join(cfg, "hub-sessions.json"), JSON.stringify({ [midCoordinator]: { coordinatorId: randomUUID(), name: "mid", cwd: hubRoot, saved: Date.now() }, [scheduledCoordinator]: { fromScheduled: true, cwd: hubRoot, saved: Date.now() } }));
const hubSettings = createSettings({ file: join(cfg, "hub-settings.json") });
hubSettings.set({ orchestration: { enabled: true, closeFinished: true }, terminalAccess: { enabled: false }, inlineTask: { enabled: false }, fork: { enabled: false } });
const hubD = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: join(cfg, "hub-sessions.json"), history, listCache: false, modelListWaitMs: 0, sides: hub, codex: { command: [process.execPath, "no-codex"] }, push: { publicKey: "", subscribe: () => false, send: async () => {} } });
await new Promise<void>((r) => hubD.listen(0, "127.0.0.1", () => r()));
const hubPort = (hubD.address() as AddressInfo).port;
afterAll(() => void (hubD.close(), side.close(), hub.close()));

const LABEL = wslSide("Ubuntu").label;
const coordinator = randomUUID();
const tools = hubD.orchestration.tools(coordinator);
const run = async (name: string, input: object) => {
  const r = (await tools.find((t) => t.name === name)!.handler(input as never, {})) as { content: { text: string }[]; isError?: boolean };
  const text = r.content[0]!.text;
  return r.isError ? { error: text } : JSON.parse(text);
};
const wait = (a: object = {}) => run("worker_wait", { timeoutMs: 8000, ...a }) as Promise<{ events: { name: string; type: string; result?: string; reason?: string; closed?: true }[] }>;

describe("a Hub coordinator drives workers on a Side", () => {
  it("lists the Side's projects, starts a worker there, and follows it: events, read, send, close, remove (no browser connected)", async () => {
    await hub.start("wsl:Ubuntu");
    const targets = await vi.waitFor(async () => {
      const t = await run("worker_targets", {});
      expect(t.targets.some((e: { side?: string }) => e.side === LABEL)).toBe(true);
      return t;
    }, { timeout: 8000, interval: 1500 });
    expect(targets.targets.find((e: { side?: string }) => e.side === LABEL).path).toBe(repo);

    const w = await run("worker_start", { name: "w1", project: repo, prompt: "run tests", side: LABEL });
    expect(w).toMatchObject({ name: "w1", side: LABEL, cwd: repo, engine: "claude" });
    // The worker's CLI runs on the Side, with the mode the Hub chose.
    expect(runs.some((r) => r.options.cwd === repo && r.texts.includes("run tests"))).toBe(true);

    const first = await wait({ names: ["w1"] });
    expect(first.events).toEqual([expect.objectContaining({ name: "w1", type: "turn_end", result: "done: run tests" })]);
    // The Side closes the CLI after the turn; the hub never holds it (background subscription).
    await vi.waitFor(async () => expect((await run("worker_list", {})).workers[0].live).toBe(false), { timeout: 5000 });
    const list = await run("worker_list", {});
    expect(list.workers[0]).toMatchObject({ name: "w1", sessionId: w.sessionId, side: LABEL, state: "idle" });
    expect((await run("worker_read", { name: "w1" })).entries.join("\n")).toContain("reply: done: run tests");

    expect(await run("worker_send", { name: "w1", text: "again" })).toMatchObject({ delivered: "new turn" });
    expect((await wait({ names: ["w1"] })).events[0]).toMatchObject({ type: "turn_end", result: "done: again" });
    expect(await run("worker_keep_open", { name: "w1", keepOpen: true })).toEqual({ name: "w1", keepOpen: true });
    expect(await run("worker_close", { name: "w1" })).toEqual({ name: "w1", closed: true });
    expect(await run("worker_remove", { name: "w1" })).toEqual({ name: "w1", removed: true });
    expect((await run("worker_list", {})).workers).toEqual([]);
  }, 40000);

  it("refuses a Codex worker on the Side, named or found by its path, before the Side hears of it", async () => {
    const before = hubSent.length;
    const error = expect.stringMatching(/^Codex workers run on this computer only/);
    expect(await run("worker_start", { name: "cx", project: repo, prompt: "hi", engine: "codex", side: LABEL })).toEqual({ error });
    expect(await run("worker_start", { name: "cx", project: repo, prompt: "hi", engine: "codex" })).toEqual({ error });
    expect(hubSent.slice(before).filter((t) => /worker\.start|session\.create/.test(t))).toEqual([]);
  });

  it("a Hub browser hears that a worker removed by worker_remove is deleted, so its tab closes", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${hubPort}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${hubPort}` });
    const inbox: ServerMessage[] = [];
    ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    const w = await run("worker_start", { name: "wdel", project: repo, prompt: "hi", side: LABEL });
    await wait({ names: ["wdel"] });
    await run("worker_close", { name: "wdel" });
    expect(await run("worker_remove", { name: "wdel" })).toEqual({ name: "wdel", removed: true });
    await vi.waitFor(() => expect(inbox).toContainEqual({ type: "sessions.changed", deleted: w.sessionId }), { timeout: 5000 });
    ws.close();
  }, 40000);

  it("a new branch gets its worktree on the Side", async () => {
    const w = await run("worker_start", { name: "w2", project: repo, branch: "feat-x", prompt: "hello", side: LABEL });
    expect(w).toMatchObject({ name: "w2", side: LABEL, project: "app", branch: "feat-x" });
    expect(w.cwd).toBe(join(repo, ".claude", "worktrees", "feat-x"));
    expect((await wait({ names: ["w2"] })).events[0]).toMatchObject({ type: "turn_end", result: "done: hello" });
    expect(await run("worker_remove", { name: "w2" })).toEqual({ name: "w2", removed: true });
  }, 40000);

  it.each(["worktree.create", "session.create", "session.subscribe"])("a worker_start stopped during %s leaves nothing on the Side", { tags: ["regression"], timeout: 40000 }, async (step) => {
    const ctl = new AbortController();
    const branch = `late-${step.replace(".", "-")}`;
    hubSent.length = 0;
    onHubSends = { type: step, then: () => ctl.abort() };
    const r = (await tools.find((t) => t.name === "worker_start")!.handler({ name: "late", project: repo, branch, prompt: "late", side: LABEL } as never, { signal: ctl.signal })) as { content: { text: string }[]; isError?: boolean };
    onHubSends = undefined;
    expect(hubSent.includes("session.create")).toBe(step !== "worktree.create");
    expect(ctl.signal.aborted).toBe(true);
    expect(r).toMatchObject({ isError: true, content: [{ text: "The call was stopped before it took effect." }] });
    expect(runs.some((x) => x.texts.includes("late"))).toBe(false);
    expect((await run("worker_list", {})).workers).toEqual([]);
    expect(execFileSync("git", ["worktree", "list"], { cwd: repo, encoding: "utf8" })).not.toContain(branch);
    expect(execFileSync("git", ["branch", "--list", branch], { cwd: repo, encoding: "utf8" })).toBe("");
  });

  it("a stopped worker_start keeps the Side's worktree with a file that somebody added, and names it with its branch", { tags: ["regression"], timeout: 40000 }, async () => {
    const ctl = new AbortController();
    const path = join(repo, ".claude", "worktrees", "late-dirty");
    onHubSends = { type: "session.subscribe", then: () => (writeFileSync(join(path, "mine.txt"), "x"), ctl.abort()) };
    const r = (await tools.find((t) => t.name === "worker_start")!.handler({ name: "late", project: repo, branch: "late-dirty", prompt: "late", side: LABEL } as never, { signal: ctl.signal })) as { content: { text: string }[]; isError?: boolean };
    onHubSends = undefined;
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/^The call was stopped before it took effect\. Not removed on .*: worktree .*late-dirty \(Changed since it was checked: 1 files.*\), branch late-dirty\.$/);
    expect(readFileSync(join(path, "mine.txt"), "utf8")).toBe("x");
    expect(execFileSync("git", ["branch", "--list", "late-dirty"], { cwd: repo, encoding: "utf8" })).toContain("late-dirty");
    expect((await run("worker_list", {})).workers).toEqual([]);
  });

  it("a permission request of a worker goes to the user, not the coordinator: pushed, listed as waiting, answered from a browser through the Hub", async () => {
    hubPushes.length = 0;
    await run("worker_start", { name: "w3", project: repo, prompt: "perm", side: LABEL });
    await vi.waitFor(async () => expect((await run("worker_list", {})).workers.find((x: { name: string }) => x.name === "w3")?.waitingForUser).toHaveLength(1), { timeout: 8000 });
    const list = await run("worker_list", {});
    const w = list.workers.find((x: { name: string }) => x.name === "w3");
    expect(w).toMatchObject({ state: "needs_input", waitingForUser: [expect.objectContaining({ kind: "permission", tool: "Bash" })] });
    await vi.waitFor(() => expect(hubPushes.map((p) => p.body)).toEqual([expect.stringMatching(/^Needs input · /)]), { timeout: 5000 });
    // The coordinator gets no event for it.
    expect((await wait({ names: ["w3"], timeoutMs: 0 })).events).toEqual([]);
    // The user answers in a browser connected to the Hub: the Hub routes it to the Side that owns the session.
    const ws = new WebSocket(`ws://127.0.0.1:${hubPort}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${hubPort}` });
    const inbox: ServerMessage[] = [];
    ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    ws.send(JSON.stringify({ type: "permission.respond", reqId: "r1", sessionId: w.sessionId, requestId: w.waitingForUser[0].requestId, decision: "allow" }));
    await vi.waitFor(() => expect(inbox.find((m) => m.type === "reply" && m.reqId === "r1")).toBeTruthy(), { timeout: 5000 });
    ws.close();
    expect((await wait({ names: ["w3"] })).events[0]).toMatchObject({ type: "turn_end", result: "perm: allow" });
    await run("worker_close", { name: "w3" });
    await run("worker_remove", { name: "w3" });
  }, 40000);

  it("a worker of a worker keeps its depth on the Side: the Side's own depth limit counts from the Hub's", async () => {
    const mid = hubD.orchestration.tools(midCoordinator);
    const call = async (name: string, input: object) => JSON.parse(((await mid.find((t) => t.name === name)!.handler(input as never, {})) as { content: { text: string }[] }).content[0]!.text);
    const w = await call("worker_start", { name: "deep", project: repo, prompt: "hi", side: LABEL });
    // On the Side the worker is at depth 2 (limit 2): it may not start workers of its own.
    const onSide = side.orchestration.tools(w.sessionId);
    const r = (await onSide.find((t) => t.name === "worker_start")!.handler({ name: "x", cwd: repo, prompt: "y" } as never, {})) as { content: { text: string }[]; isError?: boolean };
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/depth limit reached: you are a worker at depth 2/);
    await wait({ names: ["deep"] }).catch(() => {});
  }, 40000);
});

describe("a worker on a Side started by a scheduled session", () => {
  it("has no scheduled task tools", async () => {
    await hub.start("wsl:Ubuntu");
    const call = async (of: string, name: string, input: object) => JSON.parse(((await hubD.orchestration.tools(of).find((t) => t.name === name)!.handler(input as never, {})) as { content: { text: string }[] }).content[0]!.text);
    const toolsOf = async (of: string, name: string) => {
      const before = runs.length;
      await call(of, "worker_start", { name, project: repo, prompt: "hi", side: LABEL });
      const got = await claudeUi(await vi.waitFor(() => runs.slice(before).find((r) => r.texts.includes("hi"))?.options ?? Promise.reject(new Error("no CLI"))));
      await call(of, "worker_wait", { names: [name], timeoutMs: 8000 });
      await call(of, "worker_remove", { name });
      return [got.scheduleTools.length, got.plugin];
    };
    expect(await toolsOf(randomUUID(), "plain")).toEqual([7, true]);
    expect(await toolsOf(scheduledCoordinator, "nightly")).toEqual([0, false]);
  }, 40000);
});

describe("Peer links between a Hub's workers and a Side's", () => {
  const as = (orchestration: typeof hubD.orchestration, id: string) => async (name: string, input: object) => {
    const r = (await orchestration.tools(id).find((t) => t.name === name)!.handler(input as never, {})) as { content: { text: string }[]; isError?: boolean };
    return r.isError ? { error: r.content[0]!.text } : JSON.parse(r.content[0]!.text);
  };
  const got = (text: string) => runs.flatMap((r) => r.texts).filter((t) => t.includes(text));
  const idle = async (name: string) => vi.waitFor(async () => expect((await run("worker_list", {})).workers.find((w: { name: string }) => w.name === name)).toMatchObject({ state: "idle" }), { timeout: 8000 });

  it("messages go both ways, to nested workers too, with a wait across, three wakes, and a refusal while the Side is away", async () => {
    await hub.start("wsl:Ubuntu");
    await vi.waitFor(async () => expect((await run("worker_targets", {})).targets.some((e: { side?: string }) => e.side === LABEL)).toBe(true), { timeout: 8000, interval: 500 });
    const a = await run("worker_start", { name: "a", cwd: hubRoot, prompt: "hold" });
    const b = await run("worker_start", { name: "b", project: repo, prompt: "hi", side: LABEL });
    await idle("b");
    const c = await as(side.orchestration, b.sessionId)("worker_start", { name: "c", cwd: repo, prompt: "hi" });
    const task = { task: "t", when: "w" };
    const link = await run("peer_link", { topic: "t", workers: [{ name: "a", ...task }, { name: "b", ...task }] });
    const fromA = as(hubD.orchestration, a.sessionId);
    const fromB = as(side.orchestration, b.sessionId);
    const fromC = as(side.orchestration, c.sessionId);

    // Hub to Side: b is finished and is woken; the Hub sees whose message it was.
    expect(await fromA("peer_send", { to: "b", text: "one from a" })).toMatchObject({ to: "b", sessionId: b.sessionId, delivered: "wake" });
    await vi.waitFor(() => expect(got("one from a")).toHaveLength(1), { timeout: 8000 });
    await vi.waitFor(async () => expect((await wait({ names: ["b"], timeoutMs: 500 })).events).toContainEqual(expect.objectContaining({ type: "turn_end", wokenBy: "a" })), { timeout: 8000 });

    // Side to Hub, into a running turn (the fake ends a held turn with it), and a worker below b both ways.
    await idle("a");
    await run("worker_send", { name: "a", text: "hold" });
    expect(await fromC("peer_send", { to: "a", text: "one from c" })).toMatchObject({ sessionId: a.sessionId, delivered: "running turn" });
    await vi.waitFor(() => expect(got("one from c").length).toBeGreaterThan(0), { timeout: 8000 });
    expect(got("one from c")[0]).toContain("name=b/c");
    await idle("a");
    expect(await fromA("peer_send", { to: "b/c", text: "two from a" })).toMatchObject({ sessionId: c.sessionId });
    await vi.waitFor(() => expect(got("two from a")).toHaveLength(1), { timeout: 8000 });

    // A wait on the Side for a reply from the Hub.
    await idle("a");
    await run("worker_send", { name: "a", text: "hold" });
    const waiting = fromB("peer_send", { to: "a", text: "which port?", waitForReply: true });
    await vi.waitFor(() => expect(got("which port?")).toHaveLength(1), { timeout: 8000 });
    expect(await fromA("peer_send", { to: "b", text: "4613" })).toMatchObject({ delivered: "reply" });
    expect(await waiting).toMatchObject({ sessionId: a.sessionId, reply: "4613" });

    // The link has no wake left for a finished worker.
    let last: { error?: string; delivered?: string } = {};
    for (let i = 0; i < 4 && !last.error; i++) {
      await idle("b");
      last = await fromA("peer_send", { to: "b", text: `more ${i}` });
    }
    expect(last.error).toMatch(/used its 3 wakes, and b is finished/);
    expect((await run("peer_list", { link: link.link })).links[0].wakesLeft).toBe(0);

    // A Stop on the Side: the Side refuses for the Hub, and the Hub tells the worker its Peers again with the next prompt. A link starts no turn there.
    await run("peer_link", { link: link.link });
    await run("worker_send", { name: "b", text: "hold" });
    const peers = async () => (await run("peer_list", { link: link.link })).links[0].peers;
    expect(await peers()).toMatchObject([{ name: "a" }, { name: "b", told: true }]);
    side.orchestration.stopped(b.sessionId);
    await vi.waitFor(async () => expect(await peers()).toMatchObject([{ name: "a" }, { name: "b", told: false }]), { timeout: 8000 });
    // The Stop is under way there: the Hub still sees it running, and a changed link steers nothing in.
    expect((await run("peer_link", { link: link.link, topic: "changed" })).peers).toMatchObject([{ name: "a" }, { name: "b", told: false }]);
    await run("worker_stop", { name: "b" });
    expect((await fromA("peer_send", { to: "b", text: "after the stop" })).error).toMatch(/b was stopped/);
    await run("worker_send", { name: "b", text: "go on" });
    await vi.waitFor(() => expect(got("go on")[0]).toContain("[claude-ui peer link]"), { timeout: 8000 });
    expect(got("after the stop")).toEqual([]);
    expect(got("Topic: changed").filter((t) => t.includes("- a: t."))).toHaveLength(1);

    pipe.kill();
    await vi.waitFor(() => expect(hub.list().find((x) => x.id === "wsl:Ubuntu")!.state).not.toBe("ready"), { timeout: 5000 });
    expect((await fromA("peer_send", { to: "b", text: "away" })).error).toMatch(/b runs on .*, which is not connected/);
    await hub.start("wsl:Ubuntu");
    await vi.waitFor(async () => expect((await run("worker_list", {})).workers.find((w: { name: string }) => w.name === "b").unreachable).toBeUndefined(), { timeout: 8000 });
    await run("peer_unlink", { link: link.link });
    await wait({ timeoutMs: 500 });
  }, 90000);

  it("a Side that cannot pass Peer messages is named with the next step", async () => {
    const old = handSide(["remoteWorkers"]);
    const oldHub = createSides({ targets: [wslSide("Older")], spawn: () => old.proc, posixLocal: true });
    const c = randomUUID();
    const file = join(cfg, "older-sessions.json");
    const saved = Date.now();
    writeFileSync(file, JSON.stringify({ w1: { coordinatorId: c, name: "w1", cwd: "/side/p", side: "wsl:Older", saved } }));
    const d = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: file, history, listCache: false, modelListWaitMs: 0, sides: oldHub });
    await oldHub.start("wsl:Older");
    await vi.waitFor(() => expect(old.got.map((m) => m.type)).toContain("session.subscribe"), { timeout: 8000 });
    expect((await as(d.orchestration, c)("peer_link", { topic: "t", workers: [{ name: "w1", task: "t", when: "w" }] })).error).toBe("w1 runs on WSL: Older, which runs an older Claude UI that cannot pass Peer messages. Update it (Settings > Sides).");
    expect(old.got.map((m) => m.type)).not.toContain("peer.attach");
    d.close();
    oldHub.close();
  });
});

/** A Side driven by hand: its hello (with or without caps), its list, and what the Hub sent it. */
function handSide(caps?: string[], epoch = "e", failOn?: string, onGot?: (type: string) => void) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const got: { type: string }[] = [];
  let buf = "";
  stdin.on("data", (d) => {
    buf += d;
    const lines = buf.split("\n");
    buf = lines.pop()!;
    for (const l of lines) {
      const f = JSON.parse(l);
      if (f.o) stdout.write(JSON.stringify({ c: f.c, m: { type: "daemon_hello", daemonId: "d", logEpoch: epoch, ...(caps && { caps }) } }) + "\n");
      if (!f.m) continue;
      got.push(f.m);
      onGot?.(f.m.type);
      if (f.m.type === failOn) {
        stdout.write(JSON.stringify({ c: f.c, m: { type: "error", reqId: f.m.reqId, code: "boom", message: "refused by the test Side" } }) + "\n");
        continue;
      }
      const result = f.m.type === "session.create" ? { session: { id: "sid-fail", cwd: f.m.cwd } } : f.m.type === "worktree.create" ? { path: "/side/p/.claude/worktrees/b", branch: "b" } : f.m.type === "session.list" ? { sessions: [], projects: ["/side/p"], recentProjects: [] } : f.m.type === "session.subscribe" ? { logEpoch: epoch, seq: 0, session: { state: "idle" } } : {};
      stdout.write(JSON.stringify({ c: f.c, m: { type: "reply", reqId: f.m.reqId, result } }) + "\n");
    }
  });
  stdout.write('{"ready":true,"schema":[1,1],"version":"1.0.0"}\n');
  const exit = new EventEmitter();
  return { got, kill: () => exit.emit("exit", 1), proc: { stdin, stdout, stderr: new PassThrough(), kill: () => exit.emit("exit", 1), on: (e: string, l: (...a: any[]) => void) => exit.on(e, l) } as SideProcess };
}

describe("a Side that cannot run workers for this Hub", () => {
  it("an older Side (no remoteWorkers in its hello) is refused before anything is created", async () => {
    const old = handSide();
    const oldHub = createSides({ targets: [wslSide("Old")], spawn: () => old.proc, posixLocal: true });
    const d = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: join(cfg, "old-sessions.json"), history, listCache: false, modelListWaitMs: 0, sides: oldHub });
    await oldHub.start("wsl:Old");
    const t = d.orchestration.tools(randomUUID());
    const r = (await t.find((x) => x.name === "worker_start")!.handler({ name: "w", cwd: "/side/p", prompt: "hi", side: wslSide("Old").label } as never, {})) as { content: { text: string }[]; isError?: boolean };
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe("WSL: Old runs an older Claude UI that cannot run workers for this Hub. Update it (Settings > Sides).");
    expect(old.got.map((m) => m.type)).not.toContain("session.create");
    d.close();
    oldHub.close();
  });

  it("the Side refuses a worker with a bad name, or in bypassPermissions (session.create validation)", () => {
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "ok-name" }, "auto")).toBeUndefined();
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "Bad Name" }, "auto")).toMatch(/worker.name must be/);
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "ok" }, "bypassPermissions")).toMatch(/does not run in bypassPermissions/);
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "ok" }, "dontAsk")).toMatch(/does not run in dontAsk/);
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "ok", depth: 0 }, undefined)).toMatch(/worker.depth must be/);
    expect(checkRemoteWorker({ coordinatorId: "c1", name: "ok", fromScheduled: "x" }, undefined)).toMatch(/worker.fromScheduled must be true or absent/);
  });
});

describe("a Side that goes away and comes back", () => {
  const types = (r: { events: { type: string }[] }) => r.events.map((e) => e.type).sort();
  const start = async (name: string, prompt: string) => run("worker_start", { name, project: repo, prompt, side: LABEL });
  const dropPipe = async () => {
    pipe.kill();
    await vi.waitFor(() => expect(hub.list().find((x) => x.id === "wsl:Ubuntu")!.state).not.toBe("ready"), { timeout: 5000 });
  };

  it("a pipe drop reports unreachable; the turn that ended meanwhile replays as turn_end after back; commands fail with side_not_ready meanwhile", async () => {
    await start("away", "slow");
    await dropPipe();
    expect((await wait({ names: ["away"] })).events).toEqual([expect.objectContaining({ type: "unreachable" })]);
    expect((await run("worker_list", {})).workers.find((x: { name: string }) => x.name === "away")).toMatchObject({ unreachable: true, side: LABEL });
    expect(await run("worker_send", { name: "away", text: "x" })).toEqual({ error: expect.stringMatching(/is not running/) });
    // The turn ends on the Side while it is away (its daemon keeps running, as an SSH Side's does).
    await new Promise((r) => setTimeout(r, 900));
    await hub.start("wsl:Ubuntu");
    const got = await vi.waitFor(async () => {
      const r = await wait({ names: ["away"], timeoutMs: 0 });
      expect(r.events.length).toBeGreaterThan(0);
      return r;
    }, { timeout: 8000 });
    const all = [...got.events, ...(await wait({ names: ["away"], timeoutMs: 500 })).events];
    expect(types({ events: all })).toEqual(["back", "turn_end"]);
    expect(all.find((e) => e.type === "turn_end")!.result).toBe("done: slow");
    expect((await run("worker_list", {})).workers.find((x: { name: string }) => x.name === "away").unreachable).toBeUndefined();
    await run("worker_close", { name: "away" });
    await run("worker_remove", { name: "away" });
  }, 40000);

  it("a request pending while the pipe drops is still answerable from a Hub browser after back", async () => {
    await start("pending", "perm");
    await vi.waitFor(async () => expect((await run("worker_list", {})).workers.find((x: { name: string }) => x.name === "pending")?.waitingForUser).toHaveLength(1), { timeout: 8000 });
    const w = (await run("worker_list", {})).workers.find((x: { name: string }) => x.name === "pending");
    await dropPipe();
    await hub.start("wsl:Ubuntu");
    await vi.waitFor(async () => expect((await wait({ names: ["pending"], types: ["back"], timeoutMs: 0 })).events).toHaveLength(1), { timeout: 8000 });
    const ws = new WebSocket(`ws://127.0.0.1:${hubPort}/ws`, [WS_PROTOCOL, `${TOKEN_PROTOCOL_PREFIX}${token}`], { origin: `http://127.0.0.1:${hubPort}` });
    const inbox: ServerMessage[] = [];
    ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    ws.send(JSON.stringify({ type: "permission.respond", reqId: "r2", sessionId: w.sessionId, requestId: w.waitingForUser[0].requestId, decision: "allow" }));
    await vi.waitFor(() => expect(inbox.find((m) => m.type === "reply" && m.reqId === "r2")).toMatchObject({ result: { settled: true } }), { timeout: 5000 });
    ws.close();
    expect((await wait({ names: ["pending"], types: ["turn_end"] })).events[0]).toMatchObject({ result: "perm: allow" });
  }, 40000);

  it("a Side whose daemon restarted reports ended side_restarted (the link stays)", async () => {
    await start("restarty", "hi");
    expect((await wait({ names: ["restarty"] })).events[0]).toMatchObject({ type: "turn_end" });
    await dropPipe();
    expect((await wait({ names: ["restarty"], types: ["unreachable"] })).events).toHaveLength(1);
    side.close();
    side = makeSide();
    await hub.start("wsl:Ubuntu");
    const ended = await wait({ names: ["restarty"], types: ["ended"] });
    expect(ended.events).toEqual([expect.objectContaining({ type: "ended", reason: "side_restarted" })]);
    expect((await run("worker_list", {})).workers.map((x: { name: string }) => x.name)).toContain("restarty");
  }, 40000);

  it("a Side that stays away past its grace period reports ended side_unreachable", async () => {
    // A second Hub daemon on the same Sides, with a short grace period.
    const g = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: join(cfg, "grace-sessions.json"), history, listCache: false, modelListWaitMs: 0, sides: hub, sideGraceMs: 400, push: { publicKey: "", subscribe: () => false, send: async () => {} } });
    const gt = g.orchestration.tools(randomUUID());
    const call = async (name: string, input: object) => JSON.parse(((await gt.find((t) => t.name === name)!.handler(input as never, {})) as { content: { text: string }[] }).content[0]!.text);
    await call("worker_start", { name: "gone", project: repo, prompt: "hi", side: LABEL });
    await dropPipe();
    const r = await call("worker_wait", { names: ["gone"], timeoutMs: 8000 });
    const r2 = await call("worker_wait", { names: ["gone"], timeoutMs: 8000 });
    expect([...r.events, ...r2.events].filter((e: { type: string }) => e.type !== "turn_end").map((e: { type: string; reason?: string }) => `${e.type}${e.reason ? `:${e.reason}` : ""}`)).toEqual(["unreachable", "ended:side_unreachable"]);
    // An ended worker no longer holds a cap slot, and its Hub link can be removed while the Side is away.
    expect((await call("worker_list", {})).workers[0]).toMatchObject({ name: "gone", live: false, state: "closed" });
    // The Side returns: ended was the terminal event, no second `back` or `ended` follows.
    await hub.start("wsl:Ubuntu");
    await vi.waitFor(async () => expect((await call("worker_list", {})).workers[0].unreachable).toBeUndefined(), { timeout: 8000 });
    expect((await call("worker_wait", { names: ["gone"], timeoutMs: 1000 })).events).toEqual([]);
    // A second drop of the same Side, and its return, report nothing more for the ended worker.
    await dropPipe();
    await new Promise((r) => setTimeout(r, 1000));
    await hub.start("wsl:Ubuntu");
    await vi.waitFor(async () => expect((await call("worker_list", {})).workers[0].unreachable).toBeUndefined(), { timeout: 8000 });
    expect((await call("worker_wait", { names: ["gone"], timeoutMs: 1000 })).events).toEqual([]);
    // worker_send resumes the ended worker: it is live again, so a later drop is reported.
    await call("worker_send", { name: "gone", text: "again" });
    expect((await call("worker_wait", { names: ["gone"], types: ["turn_end"], timeoutMs: 8000 })).events).toHaveLength(1);
    await dropPipe();
    expect((await call("worker_wait", { names: ["gone"], types: ["unreachable"], timeoutMs: 8000 })).events).toEqual([expect.objectContaining({ type: "unreachable" })]);
    expect((await call("worker_wait", { names: ["gone"], types: ["ended"], timeoutMs: 8000 })).events).toHaveLength(1);
    expect(await call("worker_remove", { name: "gone" })).toEqual({ name: "gone", removed: true });
    g.close();
  }, 40000);
});

describe("a remote worker_start that fails before its first prompt", () => {
  it("leaves nothing behind: the Side's session is deleted, and the Hub keeps no link and no routing entry for it", async () => {
    const side = handSide(["remoteWorkers"], "e", "session.subscribe");
    const failHub = createSides({ targets: [wslSide("Fail")], spawn: () => side.proc, posixLocal: true });
    const d = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: join(cfg, "fail-sessions.json"), history, listCache: false, modelListWaitMs: 0, sides: failHub });
    await failHub.start("wsl:Fail");
    const t = d.orchestration.tools(randomUUID());
    const call = async (name: string, input: object) => (await t.find((x) => x.name === name)!.handler(input as never, {})) as { content: { text: string }[]; isError?: boolean };
    const r = await call("worker_start", { name: "w", cwd: "/side/p", prompt: "hi", side: wslSide("Fail").label });
    expect(r.isError).toBe(true);
    expect(side.got.map((m) => m.type)).toEqual(expect.arrayContaining(["session.create", "session.delete"]));
    expect(failHub.sessionSide.has("sid-fail")).toBe(false);
    expect(JSON.parse((await call("worker_list", {})).content[0]!.text).workers).toEqual([]);
    d.close();
    failHub.close();
  }, 30000);

  it("a session that the Side does not delete keeps its worktree, branch and link, and all three are named", { tags: ["regression"], timeout: 30000 }, async () => {
    const ctl = new AbortController();
    const side = handSide(["remoteWorkers"], "e", "session.delete", (type) => type === "session.subscribe" && ctl.abort());
    const keepHub = createSides({ targets: [wslSide("Keep")], spawn: () => side.proc, posixLocal: true });
    const d = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: join(cfg, "keep-sessions.json"), history, listCache: false, modelListWaitMs: 0, sides: keepHub });
    await keepHub.start("wsl:Keep");
    const t = d.orchestration.tools(randomUUID());
    const call = async (name: string, input: object, extra: object = {}) => (await t.find((x) => x.name === name)!.handler(input as never, extra)) as { content: { text: string }[]; isError?: boolean };
    const label = wslSide("Keep").label;
    const r = await call("worker_start", { name: "w", project: "/side/p", branch: "b", prompt: "hi", side: label }, { signal: ctl.signal });
    expect(r).toMatchObject({ isError: true, content: [{ text: `The call was stopped before it took effect. Not removed on ${label}: session sid-fail (refused by the test Side), worktree /side/p/.claude/worktrees/b, branch b.` }] });
    expect(side.got.map((m) => m.type)).toContain("session.delete");
    expect(side.got.map((m) => m.type)).not.toContain("worktree.remove");
    expect(side.got.map((m) => m.type)).not.toContain("session.prompt");
    // worker_remove still reaches it.
    expect(JSON.parse((await call("worker_list", {})).content[0]!.text).workers).toMatchObject([{ name: "w", sessionId: "sid-fail" }]);
    d.close();
    keepHub.close();
  });
});

describe("a Side runtime that is not the one a worker was seen on", () => {
  it("a Hub restart adopts the worker without events; a later attach to another Side run reports ended side_restarted", async () => {
    const coordinatorId = randomUUID();
    const sessionId = randomUUID();
    const sessions = join(cfg, "hand-sessions.json");
    writeFileSync(sessions, JSON.stringify({ [sessionId]: { coordinatorId, name: "w", cwd: "/side/p", side: "wsl:Hand", saved: Date.now() } }));
    let hand = handSide(["remoteWorkers"], "run1");
    const handHub = createSides({ targets: [wslSide("Hand")], spawn: () => hand.proc, posixLocal: true });
    const d = createDaemon({ webRoot, token, roots: [hubRoot], appSettings: hubSettings, query: workerQuery as never, projects: createProjects(), settingsFile: sessions, history, listCache: false, modelListWaitMs: 0, sides: handHub, sideGraceMs: 60_000, push: { publicKey: "", subscribe: () => false, send: async () => {} } });
    const t = d.orchestration.tools(coordinatorId);
    const call = async (name: string, input: object) => JSON.parse(((await t.find((x) => x.name === name)!.handler(input as never, {})) as { content: { text: string }[] }).content[0]!.text);
    // Before the Side is up the link is listed, and no command reaches it.
    expect((await call("worker_list", {})).workers).toEqual([expect.objectContaining({ name: "w", state: "idle", live: false })]);
    await handHub.start("wsl:Hand");
    await vi.waitFor(() => expect(hand.got.map((m) => m.type)).toContain("session.subscribe"), { timeout: 5000 });
    expect((await call("worker_wait", { timeoutMs: 0 })).events).toEqual([]);
    // The Side process ends and another run of its daemon (a new epoch) comes up.
    hand.kill();
    await vi.waitFor(() => expect(handHub.list().find((x) => x.id === "wsl:Hand")!.state).not.toBe("ready"), { timeout: 5000 });
    expect((await call("worker_wait", { timeoutMs: 2000 })).events).toEqual([expect.objectContaining({ type: "unreachable" })]);
    hand = handSide(["remoteWorkers"], "run2");
    await handHub.start("wsl:Hand");
    expect((await call("worker_wait", { timeoutMs: 5000 })).events).toEqual([expect.objectContaining({ type: "ended", reason: "side_restarted" })]);
    d.close();
    handHub.close();
  }, 30000);
});
