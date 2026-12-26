// @module-tag user-visible
// @module-tag slow
// Messages during a Codex turn and the effort picker (docs/spec.md "Codex engine"): a real daemon and the fake `codex` binary. Which rights a message gets: codex-permissions.test.ts.
import { describe, expect, it } from "vitest";
import { boot, script, until } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const command = (params: object = {}) => ({ method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "touch x", ...params } });
/** The turn waits until a message was sent to it. */
const steered = { client: true as const, method: "turn/steer", params: {} };
const notices = (d: Daemon, id: string) => d.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
const inputs = (d: Daemon, method: string) => d.sent(method).map((p) => p.input[0].text);
const interrupt = (d: Daemon, id: string) => d.request({ type: "session.interrupt", sessionId: id });

describe("A message during a Codex turn", () => {
  it("joins the turn, in order, also before the turn has an id; the session takes no queued message meanwhile", async () => {
    const d = await boot({ script: script([command()]) });
    const id = await d.session();
    await Promise.all(["first", "second", "third"].map((text) => d.prompt(id, text)));
    await until(() => d.sent("turn/steer").length === 2);
    await d.prompt(id, "fourth");
    await until(() => d.sent("turn/steer").length === 3);
    expect(inputs(d, "turn/start")).toEqual(["first"]);
    expect(inputs(d, "turn/steer")).toEqual(["second", "third", "fourth"]);
    const shown = d.parts(id).filter((p) => p.type === "user_text");
    expect(d.sent("turn/steer").map((p) => [p.threadId, p.clientUserMessageId])).toEqual(shown.slice(1).map((p) => [id, p.id]));
    expect(new Set(d.sent("turn/steer").map((p) => p.expectedTurnId)).size).toBe(1);
  });

  it.each(["late", "closed"])("starts the next turn, once, when Codex refuses it because the turn ended (%s)", async (how) => {
    const d = await boot({ script: `${script([steered])},plain`, env: { FAKE_CODEX_STEER: how } });
    const id = await d.session();
    await d.prompt(id, "first");
    await d.prompt(id, "second");
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === 2);
    expect(inputs(d, "turn/start")).toEqual(["first", "second"]);
    expect(inputs(d, "turn/steer")).toEqual(["second"]);
    expect(d.parts(id).filter((p) => p.type === "user_text").map((p) => p.text)).toEqual(["first", "second"]);
    expect(notices(d, id)).toEqual([]);
  });

  it("Stop: one the model did not read is named in a notice and not sent; one it read is not", async () => {
    const d = await boot({ script: script([{ ...steered, params: { clientUserMessageId: "read" } }, { notify: true, method: "item/started", params: { item: { type: "userMessage", id: "u2", clientId: "read", content: [] } } }], { open: true }).concat(",plain") });
    const id = await d.session();
    await d.prompt(id, "first");
    await d.prompt(id, "read");
    await until(() => d.sent("turn/steer").length === 1);
    const long = "unread ".repeat(30);
    await d.prompt(id, long);
    await until(() => d.sent("turn/steer").length === 2);
    await interrupt(d, id);
    await d.idle(id);
    expect(notices(d, id)).toEqual([`Codex did not read "${long.slice(0, 80)}…" before the turn ended. Send it again.`]);
    expect(d.sent("turn/start")).toHaveLength(1);
    await d.prompt(id, "next");
    await until(() => d.sent("turn/start").length === 2);
    expect(inputs(d, "turn/start")[1]).toBe("next");
  });

  it("Stop before Codex got the prompt names it in a notice", async () => {
    const d = await boot({ settings: { terminalAccess: { enabled: false }, fork: { enabled: false }, inlineTask: { enabled: false }, chat: { visualize: false } }, env: { FAKE_CODEX_HANG_ON: "config/read" } });
    const id = await d.session();
    await d.prompt(id, "first");
    await until(() => d.sent("config/read").length === 1);
    await d.prompt(id, "second");
    await interrupt(d, id);
    await d.idle(id);
    expect(notices(d, id)).toEqual(["first", "second"].map((text) => `Codex did not read "${text}" before the turn ended. Send it again.`));
    expect(d.sent("turn/start")).toEqual([]);
  });

  it("one that Codex refuses for another reason is named in a notice and not sent again", async () => {
    const d = await boot({ script: `${script([steered])},plain`, env: { FAKE_CODEX_STEER: "disk full" } });
    const id = await d.session();
    await d.prompt(id, "first");
    await d.prompt(id, "second");
    await d.idle(id);
    expect(notices(d, id)).toEqual(['Could not send "second" to Codex: Codex refused the request: disk full']);
    expect(d.sent("turn/start")).toHaveLength(1);
  });

  it("a failed turn sends no waiting message: it is named in a notice", async () => {
    const failed = { notify: true as const, method: "turn/completed", params: { turn: { id: "00000000-0000-7000-8000-000000000002", status: "failed", error: { message: "Usage limit reached", codexErrorInfo: "usageLimitExceeded" } } } };
    const d = await boot({ script: script([command(), failed], { open: true }).concat(",plain") });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "first");
    const card = await d.card(id);
    // Waits for the next turn: the mode is stricter now.
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id, "second");
    await d.respond(card, "allow");
    await d.idle(id);
    expect(notices(d, id).slice(1)).toEqual(["Usage limit reached", 'Codex did not read "second" before the turn ended. Send it again.']);
    expect(d.events(id).some((p) => p.type === "limit_stop" && p.stopped)).toBe(true);
    expect(d.sent("turn/start")).toHaveLength(1);
  });

  it("that the model did not read when the turn completed starts the next turn, before a later one", async () => {
    const d = await boot({ script: `${script([command()])},plain,plain` });
    const id = await d.session("acceptEdits");
    await d.prompt(id, "first");
    const card = await d.card(id);
    await d.prompt(id, "second");
    await until(() => d.sent("turn/steer").length === 1);
    // This one waits: the mode is stricter now.
    await d.request({ type: "session.setPermissionMode", sessionId: id, mode: "default" });
    await d.prompt(id, "third");
    await d.respond(card, "allow");
    await until(() => d.sent("turn/start").length === 3);
    expect(inputs(d, "turn/start")).toEqual(["first", "second", "third"]);
  });
});

describe("The effort of a Codex session", () => {
  const effortOf = (p: any) => p.collaborationMode.settings.reasoning_effort;
  const set = (d: Daemon, id: string, effort: string) => d.request({ type: "session.setEffort", sessionId: id, effort });
  const turns = async (d: Daemon, id: string) => {
    const n = d.sent("turn/start").length + 1;
    await d.prompt(id);
    await until(() => d.parts(id).filter((p) => p.type === "turn_result").length === n);
    return effortOf(d.sent("turn/start")[n - 1]);
  };

  it("offers the levels Codex lists per model, without those claude-ui does not know", async () => {
    const d = await boot();
    const { models } = (await d.request({ type: "models.list", engine: "codex", cwd: d.project })).result;
    expect(models.map((m: any) => [m.value, m.supportsEffort, m.supportedEffortLevels])).toEqual([
      ["default", true, ["low", "medium", "high"]],
      ["mock-model", true, ["low", "medium", "high"]],
      ["mock-code", true, ["low"]],
    ]);
  });

  it("a picked level goes with the next turn, Default sends the configured one, a level the model lacks is refused", async () => {
    const d = await boot({ script: "plain,plain,plain" });
    const id = await d.session();
    expect((await set(d, id, "low")).result.session.effort).toBe("low");
    expect(await turns(d, id)).toBe("low");
    expect(await set(d, id, "max")).toMatchObject({ type: "error", message: "Effort max is not available for this model" });
    expect(await turns(d, id)).toBe("low");
    await set(d, id, "default");
    expect(await turns(d, id)).toBe("high");
  });

  it("a model without the picked level sets it to Default; a new session with such a level says so", async () => {
    const d = await boot({ script: "plain,plain" });
    const id = await d.session();
    await set(d, id, "low");
    expect((await d.request({ type: "session.setModel", sessionId: id, model: "mock-code" })).result.session).toMatchObject({ model: "mock-code", effort: "low" });
    await d.request({ type: "session.setModel", sessionId: id, model: "default" });
    await set(d, id, "medium");
    expect((await d.request({ type: "session.setModel", sessionId: id, model: "mock-code" })).result.session).toMatchObject({ model: "mock-code", effort: "default" });
    expect(d.parts(id).find((p) => p.type === "session_effort")).toMatchObject({ effort: "default" });
    const other = (await d.request({ type: "session.create", cwd: d.project, engine: "codex", effort: "max" })).result.session.id;
    await d.request({ type: "session.subscribe", sessionId: other, sinceSeq: 0 });
    expect(await turns(d, other)).toBe("high");
    expect(notices(d, other)).toEqual(["Effort max is not available for this model; the default is used."]);
  });
});
