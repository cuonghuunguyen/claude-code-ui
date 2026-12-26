// @module-tag user-visible
// The Assistant drives Codex sessions (docs/spec.md "Assistant: drive", "Codex engine"): a real daemon and the fake `codex` binary.
import { ASSISTANT_ORIGIN } from "@claude-ui/protocol";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { boot, script, TURN } from "./codex-boot.ts";

type Daemon = Awaited<ReturnType<typeof boot>>;
const OFF = "Codex is turned off in Settings › Engines. Only the user can turn it on.";
const say = (text: string) => script([{ notify: true, method: "item/completed", params: { item: { type: "agentMessage", id: `m-${text}`, text } } }]);

/** An Assistant on Claude with access to the project, driven by its tools. */
async function assistant(d: Daemon) {
  const { cwd } = (await d.request({ type: "session.list" })).result.assistant;
  const id: string = (await d.request({ type: "session.create", cwd, engine: "claude" })).result.session.id;
  expect(await d.request({ type: "settings.project", side: "local", cwd: d.project, overrides: { assistantAccess: "full" } })).toMatchObject({ type: "reply" });
  const { assistant } = d.daemon;
  const [here, there] = InMemoryTransport.createLinkedPair();
  await assistant.mcpServers(id)!.assistant!.instance.connect(here);
  const client = new Client({ name: "t", version: "1" });
  await client.connect(there);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return r.isError ? { error: r.content[0]!.text } : JSON.parse(r.content[0]!.text);
  };
  const title = async (args: object) => (await assistant.permissionCard(id, "mcp__assistant__session_start", args as never, { name: "assistant", source: "sdk" }))!.title;
  return { id, call, title };
}

it("starts a Codex session with a model of Codex, reads it, sends to it and gets its events, also why a turn failed", async () => {
  const failed = script([], { failed: { message: "The model is overloaded." } });
  const d = await boot({ script: [say("one"), say("two"), failed].join(",") });
  const a = await assistant(d);
  const s = await a.call("session_start", { project: d.project, prompt: "go", engine: "codex", model: "mock-model", effort: "low", mode: "auto" });
  expect(s).toMatchObject({ cwd: d.project, mode: "auto", watched: true });
  expect(s.modeNote).toBeUndefined();
  const { sessionId } = s;
  const event = async () => (await a.call("session_wait", { sessionIds: [sessionId], timeoutMs: 8000 })).events[0];
  expect(await event()).toMatchObject({ type: "turn_end", result: "one" });
  // Without the mark that the prompt carries.
  await expect.poll(async () => (await d.list()).sessions.find((x) => x.id === sessionId)?.title).toBe("go");
  expect(d.sent("turn/start")[0]).toMatchObject({ threadId: sessionId, approvalsReviewer: "auto_review", collaborationMode: { settings: { model: "mock-model", reasoning_effort: "low" } } });

  expect(await a.call("session_configure", { sessionId, model: "mock-code", mode: "plan" })).toMatchObject({ model: "mock-code", mode: "plan" });
  expect(await a.call("session_send", { sessionId, text: "more" })).toEqual({ sessionId, queued: false });
  expect(await event()).toMatchObject({ type: "turn_end", result: "two" });
  expect(d.sent("turn/start")[1]).toMatchObject({ threadId: sessionId, input: [{ text: `${ASSISTANT_ORIGIN}more` }], collaborationMode: { mode: "plan", settings: { model: "mock-code" } } });
  expect((await a.call("session_read", { sessionId })).entries).toEqual([`prompt: ${ASSISTANT_ORIGIN}go`, "reply: one", "turn ended", `prompt: ${ASSISTANT_ORIGIN}more`, "reply: two", "turn ended"]);

  await a.call("session_send", { sessionId, text: "again" });
  expect(await event()).toMatchObject({ type: "turn_end", isError: true, result: "", error: "The model is overloaded." });
  expect((await a.call("session_read", { sessionId })).entries.slice(-2)).toEqual(["error: The model is overloaded.", "turn ended with an error"]);
});

it("the end of a turn without a reply that Codex started itself does not repeat the reply before", { tags: ["regression"] }, async () => {
  const kid = "00000000-0000-7000-8000-0000000000c1";
  const note = (method: string, params: object) => ({ notify: true as const, method, params });
  const turn = (id: string, status: string) => ({ turn: { id, rootTurnId: TURN, status, items: [], error: null } });
  const lines = [
    note("item/completed", { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: kid, agentPath: "/root/reader", startedAtMs: 1 } }),
    note("turn/started", { threadId: kid, ...turn("kt", "inProgress") }),
    note("item/completed", { item: { type: "agentMessage", id: "m", text: "It runs." } }),
    note("turn/completed", turn(TURN, "completed")),
    note("turn/completed", { threadId: kid, ...turn("kt", "completed") }),
    note("turn/started", turn("report", "inProgress")),
    note("turn/completed", turn("report", "completed")),
  ];
  const d = await boot({ script: script(lines, { open: true }) });
  const a = await assistant(d);
  const { sessionId } = await a.call("session_start", { project: d.project, prompt: "go", engine: "codex", model: "mock-model" });
  const results: string[] = [];
  while (results.length < 2) results.push(...(await a.call("session_wait", { sessionIds: [sessionId], timeoutMs: 8000 })).events.map((e: { result: string }) => e.result));
  expect(results).toEqual(["It runs.", ""]);
});

it("starts no Codex session while Codex is off and says so, also on the card; a switch acts on a running Assistant", async () => {
  const d = await boot({ codex: "switch", script: say("one") });
  const a = await assistant(d);
  const args = { project: d.project, prompt: "go", engine: "codex" };
  expect(await a.title(args)).toBe(`Start Codex session in ${d.project}: ${OFF.replace(/\.$/, "")}, the call will fail`);
  expect(await a.call("session_start", args)).toEqual({ error: OFF });
  expect((await a.call("setup_check")).steps.map((s: { step: string }) => s.step)).not.toContain("codex");
  expect(d.log()).toEqual([]);

  await d.request({ type: "settings.set", patch: { codex: { enabled: true } } });
  expect(await a.title(args)).toBe(`Start Codex session in ${d.project}: go`);
  expect(await a.call("session_start", args)).toMatchObject({ watched: true });
});

it("setup_check names the state of Codex without starting it, and never the e-mail", async () => {
  const row = async (d: Daemon) => (await (await assistant(d)).call("setup_check")).steps.find((s: { step: string }) => s.step === "codex");
  const d = await boot();
  expect(await row(d)).toEqual({ step: "codex", ok: true, detail: "Codex 0.179.0 is installed. Its login is checked once it runs." });
  expect(d.servers()).toEqual([]);

  const account = (state: object) => ({ FAKE_CODEX_ACCOUNT: JSON.stringify({ requiresOpenaiAuth: true, ...state }) });
  const run = async (state: object) => {
    const x = await boot({ env: account(state) });
    await x.create();
    return row(x);
  };
  expect(await run({ account: null })).toEqual({ step: "codex", ok: false, detail: "Codex 0.179.0 runs but is not signed in.", fix: "Sign in in Settings › Engines › Codex." });
  expect(await run({ account: { type: "chatgpt", email: "alice@example.com", planType: "plus" } })).toEqual({ step: "codex", ok: true, detail: "Codex 0.179.0 runs and is signed in." });
});
