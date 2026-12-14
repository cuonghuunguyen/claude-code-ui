// @module-tag contract
// The CLI holder's turn window (docs/spec.md "CLI holder"): what a reattaching daemon gets replayed, and the state the holder's Grace reads.
import { describe, expect, it } from "vitest";
import { createAdapter, type Part } from "@claude-ui/protocol";
import { TurnWindow } from "../src/cli-holder-window.ts";

const j = (m: unknown) => JSON.stringify(m);
const init = j({ type: "system", subtype: "init", uuid: "i1", session_id: "s" });
const prompt = (uuid = "p1") => j({ type: "user", uuid, message: { role: "user", content: "hi" } });
const echo = (uuid = "p1") => j({ type: "user", uuid, isReplay: true, message: { role: "user", content: "hi" } });
const assistant = (uuid: string, id = "m1") => j({ type: "assistant", uuid, message: { id, content: [] } });
const delta = (id = "m1") => j({ type: "stream_event", uuid: `se-${Math.random()}`, event: { type: "content_block_delta" }, message_id: id });
const start = (id = "m1") => j({ type: "stream_event", uuid: `ss-${id}`, event: { type: "message_start", message: { id } } });
const result = j({ type: "result", subtype: "success", uuid: "r1" });
const req = (id: string, subtype: string, extra: object = {}) => j({ type: "control_request", request_id: id, request: { subtype, ...extra } });
const answer = (id: string) => j({ type: "control_response", response: { subtype: "success", request_id: id, response: {} } });

describe("turn window", () => {
  it("replays the kept init line and the lines since the last result; a result starts a new window", () => {
    const w = new TurnWindow();
    w.out(init);
    w.in(prompt());
    w.out(echo());
    w.out(assistant("a1"));
    w.out(result);
    expect(w.replay()).toEqual([init]);
    w.in(prompt("p2"));
    w.out(echo("p2"));
    w.out(assistant("a2"));
    expect(w.replay()).toEqual([init, echo("p2"), assistant("a2")]);
    expect(w.info().uuids).toEqual(["p2", "a2"]);
  });

  it("drops control responses and the requests the daemon answered; keeps an unanswered daemon MCP call", () => {
    const w = new TurnWindow();
    w.out(answer("d1"));
    w.out(req("c1", "mcp_message", { server_name: "claude-ui" }));
    w.in(answer("c1"));
    w.out(req("c2", "mcp_message", { server_name: "claude-ui" }));
    expect(w.replay()).toEqual([req("c2", "mcp_message", { server_name: "claude-ui" })]);
  });

  it("drops unanswered permission, dialog and hook requests: a new initialize redelivers or resolves them", () => {
    const w = new TurnWindow();
    w.out(req("c1", "can_use_tool"));
    w.out(req("c2", "request_user_dialog"));
    w.out(req("c3", "hook_callback"));
    expect(w.replay()).toEqual([]);
    expect(w.info().state).toBe("waiting");
  });

  it("drops the stream events of a message once its complete assistant line came", () => {
    const w = new TurnWindow();
    w.out(start("m1"));
    w.out(delta("m1"));
    w.out(assistant("a1", "m1"));
    w.out(start("m2"));
    const d2 = delta("m2");
    w.out(d2);
    expect(w.replay()).toEqual([assistant("a1", "m1"), start("m2"), d2]);
  });

  it("drops a message's stream events as the CLI sends them (only message_start names the message), per subagent stream too", { tags: ["regression"] }, () => {
    const w = new TurnWindow();
    const ev = (event: object, parent: string | null = null) => j({ type: "stream_event", uuid: `e-${Math.random()}`, parent_tool_use_id: parent, event });
    const lines = [
      ev({ type: "message_start", message: { id: "m1" } }),
      ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "Bash", input: {} } }),
      ev({ type: "message_start", message: { id: "s1" } }, "ag"),
      ev({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"command":"sleep 20"}' } }),
      ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "sub" } }, "ag"),
      ev({ type: "message_stop" }),
    ];
    for (const l of lines) w.out(l);
    w.out(assistant("a1", "m1"));
    // The subagent's message is not complete yet: its events stay.
    expect(w.replay()).toEqual([lines[2], lines[4], assistant("a1", "m1")]);
  });

  it("a restart during a later text block of a streaming message: the replay names the message, so no orphan streaming part or duplicate text", { tags: ["regression"] }, () => {
    const w = new TurnWindow();
    const ev = (event: object) => j({ type: "stream_event", uuid: `e-${Math.random()}`, parent_tool_use_id: null, event });
    const block = (text: string) => j({ type: "assistant", uuid: `a-${text}`, message: { id: "m1", role: "assistant", content: [{ type: "text", text }] } });
    const before = [
      ev({ type: "message_start", message: { id: "m1" } }),
      ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } }),
      ev({ type: "content_block_stop", index: 0 }),
      block("Hi"),
      ev({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }),
      ev({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Done" } }),
    ];
    for (const l of before) w.out(l);
    // The daemon restarts here: a fresh adapter gets the replay, then the CLI's live lines.
    const live = [ev({ type: "content_block_stop", index: 1 }), block("Done"), ev({ type: "message_delta", delta: { stop_reason: "end_turn" } }), ev({ type: "message_stop" })];
    const adapter = createAdapter({ resumed: true });
    const parts = [...w.replay(), ...live].flatMap((l) => adapter.convert(JSON.parse(l)) as Part[]);
    const last = new Map(parts.filter((p) => p.type === "assistant_text").map((p) => [p.id, p]));
    expect([...last.values()].map((p) => ({ id: p.id, text: (p as { text: string }).text, streaming: (p as { streaming: boolean }).streaming }))).toEqual([
      { id: "m1:0", text: "Hi", streaming: false },
      { id: "m1:1", text: "Done", streaming: false },
    ]);
    // Once the message ends, its message_start goes too.
    for (const l of live) w.out(l);
    expect(w.replay().some((l) => l.includes("message_start"))).toBe(false);
  });

  it("drops the oldest lines past its cap and reports the cut", () => {
    const w = new TurnWindow(200);
    for (let i = 0; i < 10; i++) w.out(assistant(`a${i}`, `m${i}`));
    const info = w.info();
    expect(info.truncated).toBe(true);
    expect(w.replay().join("").length).toBeLessThanOrEqual(200);
    expect(info.uuids.at(-1)).toBe("a9");
  });

  it("tracks running, waiting and idle, and a live background task", () => {
    const w = new TurnWindow();
    expect(w.info().state).toBe("idle");
    w.in(prompt());
    expect(w.info().state).toBe("running");
    w.out(req("c1", "can_use_tool"));
    expect(w.info().state).toBe("waiting");
    w.in(answer("c1"));
    expect(w.info().state).toBe("running");
    w.out(j({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "t", task_type: "bash", description: "x" }] }));
    w.out(result);
    expect(w.info()).toMatchObject({ state: "idle", background: true });
    w.out(j({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w", task_type: "x", description: "watch", ambient: true }] }));
    expect(w.info().background).toBe(false);
    // A turn the CLI starts itself (a task notification): its stream marks it running.
    w.out(assistant("a5", "m5"));
    expect(w.info().state).toBe("running");
  });

  it("a shouldQuery false record starts no turn", () => {
    const w = new TurnWindow();
    w.in(j({ type: "user", uuid: "b1", shouldQuery: false, message: { role: "user", content: "<bash-input>ls</bash-input>" } }));
    expect(w.info().state).toBe("idle");
  });

  it("Grace: an unattached idle CLI is due after the minutes; a running turn or background task holds it; 0 = never", () => {
    const w = new TurnWindow();
    const t0 = 1_000_000;
    w.detached(t0);
    expect(w.graceDue(t0 + 9 * 60_000, 10)).toBe(false);
    expect(w.graceDue(t0 + 10 * 60_000, 10)).toBe(true);
    expect(w.graceDue(t0 + 99 * 60_000, 0)).toBe(false);
    w.in(prompt());
    expect(w.graceDue(t0 + 99 * 60_000, 10)).toBe(false);
    // The turn ends while unattached: the count starts at its end.
    w.out(result, t0 + 50 * 60_000);
    expect(w.graceDue(t0 + 55 * 60_000, 10)).toBe(false);
    expect(w.graceDue(t0 + 60 * 60_000, 10)).toBe(true);
    w.attached();
    expect(w.graceDue(t0 + 999 * 60_000, 10)).toBe(false);
  });
});
