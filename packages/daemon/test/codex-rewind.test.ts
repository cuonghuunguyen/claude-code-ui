// @module-tag user-visible
// @module-tag slow
// Rewind, /compact and /clear of a Codex session (docs/spec.md "Codex engine"): a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { boot, script, THREAD, TURN, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const CHILD = "00000000-0000-7000-8000-0000000000c1";
const note = (method: string, params: object) => ({ notify: true as const, method, params });
const spawned = note("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: THREAD, receiverThreadIds: [CHILD] } });
const childTurn = note("turn/started", { threadId: CHILD, turn: { id: "child-turn" } });
const childDone = note("turn/completed", { threadId: CHILD, turn: { id: "child-turn", status: "completed", items: [], error: null } });
const command = note("item/started", { item: { type: "commandExecution", id: "c1", source: "unifiedExecStartup", command: "/bin/zsh -lc 'sleep 40'", status: "inProgress" } });
const ask = { method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "/bin/zsh -lc 'touch a'" } };
const usage = (totalTokens: number) => note("thread/tokenUsage/updated", { turnId: TURN, tokenUsage: { total: {}, last: { totalTokens, inputTokens: totalTokens, cachedInputTokens: 0, outputTokens: 0 }, modelContextWindow: 1000 } });

const turns = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "turn_result").length;
/** Sends the prompts one after the other; the ids of their messages. */
async function run(d: Daemon, id: string, ...texts: string[]) {
  for (const text of texts) {
    const n = turns(d, id);
    await d.prompt(id, text);
    await until(() => turns(d, id) > n && d.state(id) === "idle");
  }
  return d.parts(id).filter((p) => p.type === "user_text").map((p) => p.id as string);
}
const preview = (d: Daemon, id: string, userMessageId: string) => d.request({ type: "session.rewindPreview", sessionId: id, userMessageId });
const rewind = (d: Daemon, id: string, userMessageId: string, mode = "conversation") => d.request({ type: "session.rewind", sessionId: id, userMessageId, mode });
/** `d` ends, a new daemon opens the session. */
async function restart(d: Daemon, id: string, o: Parameters<typeof boot>[0] = {}) {
  d.close();
  const next = await boot({ root: d.root, ...o });
  await next.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
  return next;
}
/** The threads that Codex stores, changed as another Codex does it. */
const stored = (d: Daemon, change: (threads: any[]) => void) => {
  const threads = JSON.parse(readFileSync(join(d.root, "threads.json"), "utf8"));
  change(threads);
  writeFileSync(join(d.root, "threads.json"), JSON.stringify(threads));
};
const cliTurn = (n: number) => ({ id: `cli-${n}`, status: "completed", completedAt: 1, items: [{ type: "userMessage", id: `cli-ask-${n}`, clientId: null, content: [{ type: "text", text: `ask ${n}` }] }, { type: "agentMessage", id: `cli-answer-${n}`, text: `answer ${n}` }] });
const saved = (d: Daemon, id: string) => JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[id];
/** The prompts on screen. */
const asked = (d: Daemon, id: string) => {
  let out: any[] = [];
  for (const p of d.events(id)) {
    if (p.type === "rewind") out = out.slice(0, out.findIndex((x) => x.id === p.userMessageId));
    else if (p.type === "user_text" && !out.some((x) => x.id === p.id)) out.push(p);
  }
  return out.map((p) => p.text);
};
const notices = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "notice").map((p) => p.text as string);

describe("Codex rewind", () => {
  it("cuts before the prompt's turn, says that files stay, and refuses the code modes", async () => {
    const d = await boot({ script: [script([usage(100)]), script([usage(500)]), script([usage(700)]), "plain"].join() });
    const id = await d.session();
    const [first, second] = await run(d, id, "one", "two", "three");
    const turn = (n: number) => d.parts(id).filter((p) => p.type === "turn_result")[n].id.replace("turn:", "");
    const used = () => d.events(id).filter((p) => p.type === "context_usage").at(-1).usage.totalTokens;
    expect(used()).toBe(700);
    expect((await preview(d, id, second!)).result).toEqual({ filesChanged: [], insertions: 0, deletions: 0, conversation: true, modes: ["conversation"], filesKept: true, lastTurn: turn(2) });
    for (const mode of ["code", "both"]) expect(await rewind(d, id, second!, mode)).toMatchObject({ type: "error", code: "rewind_failed", message: expect.stringContaining("files stay") });
    // The preview the user confirmed did not have the third turn.
    expect(await d.request({ type: "session.rewind", sessionId: id, userMessageId: second, mode: "conversation", lastTurn: turn(1) })).toMatchObject({ type: "error", message: expect.stringContaining("The turns of this session changed") });
    expect(d.sent("thread/revert")).toEqual([]);
    expect((await rewind(d, id, second!)).type).toBe("reply");
    expect(d.sent("thread/revert")).toEqual([{ threadId: id, beforeTurnId: turn(1) }]);
    expect(d.parts(id).filter((p) => p.type === "rewind").map((p) => p.userMessageId)).toEqual([second]);
    expect(used()).toBe(100);
    // The first prompt, then a new one.
    expect((await rewind(d, id, first!)).type).toBe("reply");
    expect(used()).toBe(0);
    // Codex keeps it without a turn.
    expect((await d.list()).sessions.map((s) => s.id)).toEqual([id]);
    for (const act of [{ type: "session.rename", title: "Kept" }, { type: "session.archive", archived: true }, { type: "session.archive", archived: false }]) expect((await d.request({ sessionId: id, ...act })).type).toBe("reply");
    await run(d, id, "four");
  });

  it.each([
    ["a message that joined a turn", [note("item/completed", { item: { type: "userMessage", id: "u2", clientId: "joined", content: [{ type: "text", text: "also" }] } })], "joined", "joined a running turn"],
    ["a message Codex never read", [], "unknown", "never read"],
    ["a running subagent", [spawned, childTurn], undefined, "Background work still runs"],
    ["a running command", [command], undefined, "Background work still runs"],
  ])("is refused, with nothing cut: %s", async (_name, lines, target, message) => {
    const d = await boot({ script: script(lines) });
    const id = await d.session();
    const [prompt] = await run(d, id, "one");
    expect(await rewind(d, id, target ?? prompt!)).toMatchObject({ type: "error", message: expect.stringContaining(message) });
    if (target) expect(await preview(d, id, target)).toMatchObject({ type: "error", message: expect.stringContaining(message) });
    expect(d.sent("thread/revert")).toEqual([]);
    expect(d.parts(id).some((p) => p.type === "rewind")).toBe(false);
  });

  it("keeps the end of the turn before when it came below the prompt, and tells no turn end twice", async () => {
    const late = note("item/completed", { item: { type: "agentMessage", id: "late", text: "after the card" } });
    const d = await boot({ script: [script([ask, late]), script([note("item/completed", { item: { type: "agentMessage", id: "cut", text: "second" } })])].join() });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "one");
    const card = await d.card(id);
    // The next message waits for a turn of the stricter mode, the first turn writes on below it.
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id, "two");
    await d.respond(card, "deny");
    await until(() => turns(d, id) === 2 && d.state(id) === "idle");
    const second = d.parts(id).filter((p) => p.type === "user_text")[1].id;
    expect((await rewind(d, id, second)).type).toBe("reply");
    const events = d.events(id);
    const after = events.slice(events.findIndex((p) => p.type === "rewind"));
    expect(after.filter((p) => ["assistant_text", "user_text", "turn_result"].includes(p.type)).map((p) => p.text)).toEqual(["after the card"]);
  });

  it("shows the context usage of the last turn that has one, 0 when none is left", async () => {
    const d = await boot({ script: [script([], { method: "thread/shellCommand" }), script([usage(100)]), script([], { method: "thread/shellCommand" }), script([usage(700)])].join() });
    const id = await d.session();
    const bash = async () => {
      const ends = () => d.events(id).filter((p) => p.type === "session_state" && p.state === "idle").length;
      const n = ends();
      await d.request({ type: "session.bash", sessionId: id, command: "ls" });
      await until(() => ends() > n);
    };
    const used = () => d.events(id).filter((p) => p.type === "context_usage").at(-1).usage.totalTokens;
    await bash();
    await run(d, id, "one");
    await bash();
    const [first, second] = await run(d, id, "two");
    expect(used()).toBe(700);
    expect((await rewind(d, id, second!)).type).toBe("reply");
    expect(used()).toBe(100);
    expect((await rewind(d, id, first!)).type).toBe("reply");
    expect(used()).toBe(0);
  });

  it("is refused during a turn", async () => {
    const d = await boot({ script: ["plain", script([ask])].join() });
    const id = await d.session();
    const [prompt] = await run(d, id, "one");
    await d.prompt(id, "two");
    await d.card(id);
    expect(await rewind(d, id, prompt!)).toMatchObject({ type: "error", message: "Stop the turn first" });
    expect(d.sent("thread/revert")).toEqual([]);
  });

  it("a cut Codex refuses leaves the session as it is; a prompt during the rewind is refused", async () => {
    const d = await boot({ script: "plain,plain", env: { FAKE_CODEX_REVERT_ERROR: "disk full" } });
    const id = await d.session();
    const [prompt] = await run(d, id, "one");
    const cut = rewind(d, id, prompt!);
    expect(await d.request({ type: "session.prompt", sessionId: id, text: "two" })).toMatchObject({ type: "error", message: "Rewinding; send again in a moment" });
    expect(await cut).toMatchObject({ type: "error", message: expect.stringContaining("disk full") });
    expect(d.parts(id).some((p) => p.type === "rewind")).toBe(false);
    await run(d, id, "three");
  });

  it.each([
    ["is deleted before a stricter turn", false, [{ threadId: CHILD }]],
    ["stays when another Codex used it since", true, []],
  ])("a wide subagent of a cut turn %s, after a restart", async (_name, used, deleted) => {
    const a = await boot({ script: ["plain", script([spawned, childTurn, childDone])].join(), allowBypass: true });
    const id = await a.session("bypassPermissions");
    const [, second] = await run(a, id, "one", "two");
    expect((await rewind(a, id, second!)).type).toBe("reply");
    expect(saved(a, id).codexSubagents).toMatchObject({ [CHILD]: { modes: ["bypassPermissions"], turns: ["child-turn"] } });
    if (used) stored(a, (threads) => threads.find((t) => t.id === CHILD).turns.push(cliTurn(1)));
    const d = await restart(a, id, { script: "plain", allowBypass: true });
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    const n = turns(d, id);
    await d.prompt(id, "three");
    await until(() => turns(d, id) > n && d.state(id) === "idle");
    expect(d.sent("thread/delete")).toEqual(deleted);
    expect(!!saved(d, id).codexSubagents?.[CHILD]).toBe(used);
  });

  it("a wide subagent of a cut turn is deleted by a stricter mode, without a restart", async () => {
    const d = await boot({ script: script([spawned, childTurn, childDone]), allowBypass: true });
    const id = await d.session("bypassPermissions");
    const [prompt] = await run(d, id, "one");
    expect((await rewind(d, id, prompt!)).type).toBe("reply");
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    expect(d.sent("thread/delete")).toEqual([{ threadId: CHILD }]);
  });

  it("keeps what a subagent of the turn before did after the prompt that is cut", async () => {
    const late = [note("item/completed", { threadId: CHILD, item: { type: "agentMessage", id: "late", text: "late" } }), childDone];
    const d = await boot({ script: [script([spawned, childTurn]), script(late)].join() });
    const id = await d.session();
    const [, second] = await run(d, id, "one", "two");
    const at = d.events(id).length;
    expect((await rewind(d, id, second!)).type).toBe("reply");
    expect(d.events(id).slice(at).filter((p) => p.type === "assistant_text" || p.type === "tool_result").map((p) => [p.id, p.parentId])).toEqual([["late", "spawn"], ["spawn:result", undefined]]);
  });

  it("cuts after a restart too; a subagent of the cut turn that is reported later is interrupted", async () => {
    const a = await boot({ script: "plain,plain", allowBypass: true });
    // In this mode nothing is stopped for its rights.
    const id = await a.session("bypassPermissions");
    const [, second] = await run(a, id, "one", "two");
    const cut = a.parts(id).filter((p) => p.type === "turn_result")[1].id.replace("turn:", "");
    const late = script([note("turn/started", { threadId: CHILD, turn: { id: "child-turn", rootTurnId: cut } })]);
    const d = await restart(a, id, { script: late, allowBypass: true });
    await until(() => asked(d, id).length === 2);
    expect((await preview(d, id, second!)).type).toBe("reply");
    expect((await rewind(d, id, second!)).type).toBe("reply");
    expect(d.sent("thread/revert")).toEqual([{ threadId: id, beforeTurnId: cut }]);
    expect(asked(d, id)).toEqual(["one"]);
    await d.prompt(id, "three");
    await until(() => d.sent("turn/interrupt").length === 1);
    expect(d.sent("turn/interrupt")).toEqual([{ threadId: CHILD, turnId: "child-turn" }]);
    const last = await restart(d, id);
    await until(() => asked(last, id).length > 1);
    expect(asked(last, id)).toEqual(["one", "three"]);
  });

  it("turns of the Codex CLI are shown before a rewind can cut them; its own prompts are cut points", async () => {
    const a = await boot({ script: "plain" });
    const id = await a.session();
    await run(a, id, "one");
    stored(a, ([t]) => t.turns.push(cliTurn(1)));
    const d = await restart(a, id);
    await until(() => asked(d, id).length === 2);
    const refused = { type: "error", message: "The turns of this session changed; it shows them now. Check them, then rewind again." };
    stored(d, ([t]) => t.turns.push(cliTurn(2)));
    expect(await preview(d, id, "cli-ask-1")).toMatchObject(refused);
    expect(asked(d, id)).toEqual(["one", "ask 1", "ask 2"]);
    expect((await preview(d, id, "cli-ask-1")).type).toBe("reply");
    stored(d, ([t]) => t.turns.push(cliTurn(3)));
    expect(await rewind(d, id, "cli-ask-1")).toMatchObject(refused);
    expect(d.parts(id).some((p) => p.type === "assistant_text" && p.text === "answer 3")).toBe(true);
    expect(d.sent("thread/revert")).toEqual([]);
    expect((await rewind(d, id, "cli-ask-1")).type).toBe("reply");
    expect(asked(d, id)).toEqual(["one"]);
  });

  it.each(["the next prompt", "the rewind panel"])("a failed turn of another Codex, found by %s, tells the 401 without its address", { tags: ["regression"] }, async (by) => {
    const a = await boot({ script: "plain" });
    const id = await a.session();
    await run(a, id, "one");
    stored(a, ([t]) => t.turns.push(cliTurn(1)));
    const d = await restart(a, id, { script: "plain" });
    await until(() => asked(d, id).length === 2);
    const error = { message: "unexpected status 401 Unauthorized, url: https://api.example.com/v1?k=1", codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } };
    stored(d, ([t]) => t.turns.push({ ...cliTurn(2), status: "failed", error }));
    if (by === "the next prompt") await d.prompt(id, "two");
    else expect(await preview(d, id, "cli-ask-1")).toMatchObject({ type: "error", message: expect.stringContaining("The turns of this session changed") });
    await until(() => notices(d, id).length > 0);
    expect(notices(d, id)).toContain("The model provider refused the login of Codex (401).");
    expect(JSON.stringify(d.inbox)).not.toContain("api.example.com");
  });
});

describe("Codex slash commands", () => {
  it("lists /compact, /clear, /review and /goal; Quick compact is a gap", async () => {
    const d = await boot();
    const id = await d.session();
    expect(d.parts(id).find((p) => p.type === "commands").commands.map((c: { name: string }) => c.name)).toEqual(["compact", "clear", "review", "goal"]);
    expect((await d.list()).engines.find((e) => e.engine === "codex").capabilities).toMatchObject({ slashCommands: true, quickCompact: false, quickCompactInPlace: false });
    expect(await d.request({ type: "session.quickCompact", sessionId: id })).toMatchObject({ type: "error", message: expect.stringContaining("Use /compact") });
  });

  it("/compact runs as a turn with one manual divider; it is refused in an empty session and during a turn", async () => {
    const d = await boot({ script: ["compact", "compact", script([ask])].join() });
    const id = await d.session();
    await d.prompt(id, "/compact");
    await until(() => notices(d, id).includes("Nothing to compact yet"));
    // As the first message of a new session it says so too: the web app drops its bubble.
    const first = (text: string) => d.request({ type: "session.create", cwd: d.project, engine: "codex", first: { once: text, permissionMode: "default", text, images: [] } });
    expect((await first("/compact")).result.first).toEqual({ taken: true, local: true });
    await run(d, id, "one");
    await d.prompt(id, " /compact ");
    await until(() => turns(d, id) === 2 && d.state(id) === "idle");
    expect(d.sent("thread/compact/start")).toEqual([{ threadId: id }]);
    expect(d.parts(id).filter((p) => p.type === "compaction")).toMatchObject([{ trigger: "manual" }]);
    expect(d.parts(id).filter((p) => p.type === "user_text").map((p) => p.text)).toEqual(["one"]);
    await d.prompt(id, "two");
    await d.card(id);
    await d.prompt(id, "/compact");
    await until(() => notices(d, id).includes("Stop the turn first"));
    expect(d.sent("thread/compact/start")).toHaveLength(1);
  });

  it("/compact can be stopped; a compaction of Codex's own after it is not shown as manual", async () => {
    const auto = note("item/completed", { item: { type: "contextCompaction", id: "auto" } });
    // The compact turn waits for its Stop.
    const d = await boot({ script: ["plain", script([], { open: true, method: "thread/compact/start" }), script([auto])].join() });
    const id = await d.session();
    await run(d, id, "one");
    await d.prompt(id, "/compact");
    await until(() => d.state(id) === "running" && d.sent("thread/compact/start").length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await until(() => d.state(id) === "idle" && d.parts(id).some((p) => p.type === "turn_interrupted"));
    expect(d.sent("turn/interrupt")).toHaveLength(1);
    await run(d, id, "two");
    expect(d.parts(id).filter((p) => p.type === "compaction")).toMatchObject([{ trigger: "auto" }]);
  });

  it("text behind /compact or /clear makes it a prompt", async () => {
    const d = await boot({ script: "plain,plain" });
    const id = await d.session();
    await run(d, id, "/compact the text of notes.txt", "/clear the folder");
    expect(d.sent("turn/start").map((p) => p.input[0].text)).toEqual(["/compact the text of notes.txt", "/clear the folder"]);
  });

  it("a mode and a model picked while /clear makes the new session apply to it", async () => {
    const d = await boot({ script: "plain", allowBypass: true, env: { FAKE_CODEX_START_MS: "600" } });
    const id = await d.session("bypassPermissions");
    await run(d, id, "one");
    const cleared = d.prompt(id, "/clear");
    await until(() => d.sent("thread/start").length === 2);
    expect(await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" })).toMatchObject({ type: "reply" });
    expect(await d.request({ type: "session.setModel", sessionId: id, model: "mock-code" })).toMatchObject({ type: "reply" });
    expect(d.parts(id).some((p) => p.type === "session_cleared")).toBe(false);
    await cleared;
    await until(() => d.parts(id).some((p) => p.type === "session_cleared"));
    const heir = d.parts(id).find((p) => p.type === "session_cleared").sessionId;
    expect((await d.list()).sessions.find((s) => s.id === heir)).toMatchObject({ permissionMode: "default", model: "mock-code" });
    expect(JSON.parse(readFileSync(join(d.root, "sessions.json"), "utf8"))[heir]).toMatchObject({ permissionMode: "default", model: "mock-code" });
  });

  it("/clear moves the queue, the mode, the model and the effort to a new session, known like a created one; the old one stays", async () => {
    const d = await boot({ script: ["plain", script([ask]), "plain"].join() });
    const id = await d.session("acceptEdits");
    await d.request({ type: "session.setModel", sessionId: id, model: "mock-code" });
    await d.request({ type: "session.setEffort", sessionId: id, effort: "low" });
    await run(d, id, "one");
    // As a created session does, the new one brings its project back.
    expect((await d.list()).projects).toContain(d.project);
    await d.request({ type: "project.remove", cwd: d.project });
    expect((await d.list()).projects).not.toContain(d.project);
    const cleared = d.prompt(id, "/new");
    // Sent while the new session is made: refused, so its text is not lost.
    expect(await d.request({ type: "session.prompt", sessionId: id, text: "too early" })).toMatchObject({ type: "error", message: "Starting a new session; send again in a moment" });
    await cleared;
    const heir = () => d.parts(id).find((p) => p.type === "session_cleared")?.sessionId as string;
    await until(() => !!heir());
    expect((await d.list()).sessions.map((s) => [s.id, s.permissionMode, s.model, s.effort])).toEqual(expect.arrayContaining([[id, "acceptEdits", "mock-code", "low"], [heir(), "acceptEdits", "mock-code", "low"]]));
    expect((await d.list()).projects).toContain(d.project);
    expect(d.sent("thread/start")[1]).toEqual(d.sent("thread/start")[0]);
    expect(d.parts(id).some((p) => p.type === "rewind")).toBe(false);
    // Refused during a turn, with a notice.
    const next = heir();
    await d.request({ type: "session.subscribe", sessionId: next, sinceSeq: 0 });
    await d.prompt(next, "two");
    const card = await d.card(next);
    await d.prompt(next, "/clear");
    await until(() => notices(d, next).includes("Stop the turn first"));
    // What waits in the queue goes with a /clear that is sent while it waits.
    await d.request({ type: "session.enqueue", sessionId: next, text: "/clear" });
    await d.request({ type: "session.enqueue", sessionId: next, text: "queued" });
    await d.respond(card, "deny");
    await until(() => d.sent("turn/start").length === 3);
    const last = d.parts(next).find((p) => p.type === "session_cleared").sessionId;
    expect(d.sent("turn/start")[2]).toMatchObject({ threadId: last, input: [{ text: "queued" }] });
  });

  it("the session of a /clear keeps the mode, the model and the effort over a restart", async () => {
    const a = await boot({ script: "plain,plain" });
    const id = await a.session("acceptEdits");
    await a.request({ type: "session.setModel", sessionId: id, model: "mock-code" });
    await a.request({ type: "session.setEffort", sessionId: id, effort: "low" });
    await run(a, id, "one");
    await a.prompt(id, "/clear");
    await until(() => a.parts(id).some((p) => p.type === "session_cleared"));
    const heir = a.parts(id).find((p) => p.type === "session_cleared").sessionId as string;
    await a.request({ type: "session.subscribe", sessionId: heir, sinceSeq: 0 });
    await run(a, heir, "two");
    const d = await restart(a, heir, { script: "plain" });
    const row = async () => (await d.list()).sessions.find((s) => s.id === heir);
    for (let i = 0; i < 100 && !(await row()); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await row()).toMatchObject({ title: "two", permissionMode: "acceptEdits", model: "mock-code", effort: "low" });
    await d.prompt(heir, "three");
    await until(() => d.sent("turn/start").length === 3);
    expect(d.sent("turn/start")[2]).toMatchObject({ threadId: heir, sandboxPolicy: { type: "workspaceWrite" }, collaborationMode: { settings: { model: "mock-code", reasoning_effort: "low" } } });
  });
});
