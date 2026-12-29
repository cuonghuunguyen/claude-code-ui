// @module-tag user-visible
// @module-tag slow
// `/review` and `/goal` of a Codex session (docs/spec.md "Codex engine"): a real daemon and the fake `codex` binary (fixtures/codex/fake-codex-bin.mjs).
import { describe, expect, it } from "vitest";
import { boot, goalScript, script, THREAD, TURN, until, type Line } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const INNER = "00000000-0000-7000-8000-0000000000e1";
const G1 = "00000000-0000-7000-8000-0000000000f1";
const G2 = "00000000-0000-7000-8000-0000000000f2";
const note = (method: string, params: object) => ({ notify: true as const, method, params });
const say = (turnId: string, id: string, text: string) => note("item/completed", { turnId, item: { type: "agentMessage", id, text } });
const started = (id: string, root = id) => note("turn/started", { turn: { id, rootTurnId: root } });
const ended = (id: string) => note("turn/completed", { turn: { id, rootTurnId: id, status: "completed", items: [], error: null, durationMs: 1 } });
const goal = (status: string) => note("thread/goal/updated", { goal: { threadId: THREAD, objective: "tidy up", status } });
/** The turn waits until the daemon sends `method`. */
const gate = (method = "test/never") => ({ client: true as const, method, params: {} });

const texts = (d: Daemon, id: string, type: string) => d.parts(id).filter((p) => p.type === type).map((p) => p.text as string);
const results = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "turn_result").length;
const interrupted = (d: Daemon) => d.sent("turn/interrupt").map((p) => p.turnId);

describe("Codex /review", () => {
  it("reviews the uncommitted changes as one turn with its answer once, in the session's mode", async () => {
    const d = await boot({ script: "review" });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "/review");
    await d.idle(id);
    expect(d.sent("review/start")).toEqual([{ threadId: id, target: { type: "uncommittedChanges" } }]);
    expect(d.sent("thread/settings/update").at(-1)).toMatchObject({ approvalPolicy: "on-request", sandboxPolicy: { type: "workspaceWrite" } });
    expect(d.sent("turn/start")).toEqual([]);
    expect(texts(d, id, "assistant_text")).toEqual(["No findings."]);
    expect(texts(d, id, "notice")).toEqual(["Review started"]);
    expect(texts(d, id, "user_text")).toEqual([]);
    expect(results(d, id)).toBe(1);
    expect(interrupted(d)).toEqual([]);
  });

  it("with text reviews by those instructions; Stop takes the id of the running turn", async () => {
    const d = await boot({
      script: script(
        [
          note("item/completed", { item: { type: "enteredReviewMode", id: "in", review: "x" } }),
          note("turn/started", { turn: { id: INNER, rootTurnId: TURN } }),
          gate(),
        ],
        { method: "review/start", open: true },
      ),
    });
    const id = await d.session();
    await d.prompt(id, "/review the error paths");
    await until(() => texts(d, id, "notice").includes("Review started"));
    expect(d.sent("review/start")).toEqual([{ threadId: id, target: { type: "custom", instructions: "the error paths" } }]);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    expect(interrupted(d)).toEqual([INNER]);
    expect(texts(d, id, "notice")).toEqual(["Review started"]);
  });
});

describe("Codex /goal", () => {
  const twoTurns: Line[] = [goal("active"), started(G1), say(G1, "a1", "first step"), ended(G1), started(G2), say(G2, "a2", "done"), goal("complete"), ended(G2)];

  it("gives Codex the session's mode, takes the turns Codex starts itself and ends idle when the goal is complete", async () => {
    const d = await boot({ script: goalScript(twoTurns) });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "/goal tidy up");
    await until(() => results(d, id) === 2 && d.state(id) === "idle");
    expect(texts(d, id, "assistant_text")).toEqual(["first step", "done"]);
    expect(texts(d, id, "notice")).toEqual(["Goal set: tidy up"]);
    expect(interrupted(d)).toEqual([]);
    const sent = d.log().map((l) => l.msg?.method).filter((m) => m === "thread/settings/update" || m === "thread/goal/set");
    expect(sent).toEqual(["thread/settings/update", "thread/goal/set"]);
    expect(d.sent("thread/settings/update")[0]).toMatchObject({ approvalPolicy: "on-request", sandboxPolicy: { type: "workspaceWrite" } });
    expect(d.sent("thread/goal/set")).toEqual([{ threadId: id, origin: "user", objective: "tidy up", status: "active" }]);
    // Between the two turns the session never reads as free.
    const states = d.events(id).filter((p) => p.type === "session_state").map((p) => (p.working ? "working" : p.state));
    expect(states.slice(states.indexOf("running"), states.lastIndexOf("running"))).not.toContain("idle");
  });

  // The security rule: a turn Codex starts for a goal never runs with more than the session allows.
  it("stops a goal turn whose rules are wider than the session's mode", async () => {
    // Codex answers the narrower rules only after it started the next turn with the old ones.
    const d = await boot({ script: goalScript([goal("active"), started(G1), ended(G1), gate("thread/settings/update"), started(G2), gate()]) });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "/goal tidy up");
    await until(() => results(d, id) === 1);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await until(() => interrupted(d).includes(G2));
    expect(texts(d, id, "notice").at(-1)).toContain("wider permission mode");
    expect(results(d, id)).toBe(1);
  });

  it("a mode made stricter during a goal turn stops that turn and pauses the goal", async () => {
    const d = await boot({ script: goalScript([goal("active"), started(G1), say(G1, "a1", "working"), gate()]) });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "/goal tidy up");
    await until(() => texts(d, id, "assistant_text").length === 1);
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "plan" });
    await d.idle(id);
    expect(interrupted(d)).toEqual([G1]);
    expect(d.sent("thread/goal/set").at(-1)).toMatchObject({ status: "paused" });
    expect(texts(d, id, "notice").join(" ")).toContain("/goal resume");
    expect(d.sent("thread/settings/update").at(-1)).toMatchObject({ sandboxPolicy: { type: "readOnly" } });
  });

  it("Stop ends the goal turn and says how to remove the goal", async () => {
    const d = await boot({ script: goalScript([goal("active"), started(G1), say(G1, "a1", "working"), gate()]) });
    const id = await d.session();
    await d.prompt(id, "/goal tidy up");
    await until(() => texts(d, id, "assistant_text").length === 1);
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    expect(interrupted(d)).toEqual([G1]);
    expect(texts(d, id, "notice")).toContain("Goal paused until your next message; /goal clear removes it.");
  });

  it("a goal turn that starts while the user's prompt is not sent yet is not taken for it: the prompt still goes out", async () => {
    // After a restart Codex continues the goal at the resume, before it has the session's mode.
    const d = await boot({ script: "plain,plain", env: { FAKE_CODEX_GOAL: "tidy up" } });
    const id = await d.session();
    await d.prompt(id, "first");
    await d.idle(id);
    const states = () => d.events(id).filter((p) => p.type === "session_state").length;
    const before = states();
    process.kill(d.servers()[0]!, "SIGKILL");
    // The daemon tells the state again when it noticed.
    await until(() => states() > before);
    await d.prompt(id, "second");
    await until(() => results(d, id) === 2 && d.state(id) === "idle");
    expect(texts(d, id, "notice").join(" ")).toContain("before it had the permission mode");
    expect(d.sent("turn/start")).toHaveLength(2);
    expect(d.sent("turn/start")[1].input).toEqual([{ type: "text", text: "second" }]);
  });

  it("alone names the goal; pause, resume and clear reach Codex; a new objective clears the old one", async () => {
    const d = await boot({ script: "plain" });
    const id = await d.session();
    const run = async (text: string, answer: string) => {
      const n = texts(d, id, "notice").length;
      await d.prompt(id, text);
      await until(() => texts(d, id, "notice").length > n);
      expect(texts(d, id, "notice").at(-1)).toContain(answer);
    };
    await run("/goal", "No goal is set");
    await run("/goal pause", "No goal is set");
    await run("/goal tidy up", "Goal set: tidy up");
    await run("/goal", "Goal (active): tidy up");
    await run("/goal pause", "Goal paused");
    await run("/goal resume", "Goal resumed");
    await run("/goal ship it", "Goal set: ship it");
    await run("/goal clear", "Goal cleared");
    expect(d.log().flatMap((l) => (l.msg?.method?.startsWith("thread/goal/") && l.msg.method !== "thread/goal/get" ? [`${l.msg.method.slice(12)}${l.msg.params.status ? ` ${l.msg.params.status}` : ""}`] : []))).toEqual(["set active", "set paused", "set active", "clear", "set active", "clear"]);
    expect(d.sent("turn/start")).toEqual([]);
  });

  it("a session that is removed pauses its goal: nothing runs that nobody sees", async () => {
    const d = await boot({ script: goalScript([goal("active"), started(G1), gate()]) });
    const id = await d.session();
    await d.prompt(id, "/goal tidy up");
    await until(() => d.state(id) === "running");
    await d.request({ type: "session.interrupt", sessionId: id });
    await d.idle(id);
    expect(await d.request({ type: "session.delete", sessionId: id })).toMatchObject({ type: "reply" });
    expect(d.sent("thread/goal/set").at(-1)).toMatchObject({ status: "paused" });
  });
});
