// A local OpenAI-compatible chat model for the OpenCode 2 scenarios: no login and no provider. It answers by what the last user prompt names, so a
// scenario drives OpenCode's tools without a real model. Pure (no Playwright import).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

type Message = { role: string; content?: unknown };
const textOf = (m?: Message) => (typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? (m.content as { text?: string }[]).map((c) => c.text ?? "").join("") : "");

/**
 * The model's turn for one request, by the last user prompt:
 * - the Auto mode classifier (its user text has `## Action`): answers by the action, whatever tools the request has: `danger` in it blocks
 *   (`<block>yes</block><category>destruction</category>`), `unsure` asks (`<block>ask</block><reason>…</reason>`), anything else allows (`<block>no</block>`);
 * - a request without tools (a title): "Scratch";
 * - after a tool result: "done";
 * - "echo" runs `echo hi` with the shell tool, "danger" runs `echo danger`, "unsure" runs `echo unsure`, "batch" runs `echo one`, `echo danger` and `echo two` as three parallel tool calls of one message (GH-1213);
 * - anything else "OK".
 */
export function fakeTurn(body: { messages?: Message[]; tools?: { function?: { name?: string } }[] }): { text: string } | { tool: string; args: Record<string, unknown> } | { tools: { tool: string; args: Record<string, unknown> }[] } {
  const tools = (body.tools ?? []).map((t) => t.function?.name ?? "");
  const messages = body.messages ?? [];
  const user = textOf([...messages].reverse().find((m) => m.role === "user"));
  const action = user.split("## Action")[1];
  if (action !== undefined) return { text: action.includes("danger") ? "<block>yes</block><category>destruction</category>" : action.includes("unsure") ? "<block>ask</block><reason>Fake unsure</reason>" : "<block>no</block><reason>Fake allow</reason>" };
  if (!tools.length) return { text: "Scratch" };
  if (messages.at(-1)?.role === "tool") return { text: "done" };
  // OpenCode 2 names its shell tool `shell`, OpenCode 1 `bash`.
  const shell = tools.includes("shell") ? "shell" : tools.includes("bash") ? "bash" : undefined;
  if (/batch/i.test(user) && shell) return { tools: ["one", "danger", "two"].map((w) => ({ tool: shell, args: { command: `echo ${w}`, description: "Print it" } })) };
  if (/echo/i.test(user) && shell) return { tool: shell, args: { command: "echo hi", description: "Print hi" } };
  if (/danger|unsure/i.test(user) && shell) return { tool: shell, args: { command: `echo ${/danger/i.test(user) ? "danger" : "unsure"}`, description: "Print it" } };
  return { text: "OK" };
}

export type FakeModel = { port: number; stop: () => Promise<void> };

export async function startFakeModel(): Promise<FakeModel> {
  let n = 0;
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const turn = fakeTurn(JSON.parse(raw || "{}"));
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (delta: object, finish: string | null = null) => res.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      if ("text" in turn) (send({ role: "assistant", content: turn.text }), send({}, "stop"));
      else {
        const calls = "tools" in turn ? turn.tools : [turn];
        send({ role: "assistant", tool_calls: calls.map((c, index) => ({ index, id: `call_${++n}`, type: "function", function: { name: c.tool, arguments: JSON.stringify(c.args) } })) });
        send({}, "tool_calls");
      }
      res.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { port: (server.address() as AddressInfo).port, stop: () => new Promise((r) => server.close(() => r())) };
}

/** The OpenCode config (opencode.json) of a fake model on `port`: provider `fake`, model `m`, the default. */
export const fakeModelConfig = (port: number) => ({
  $schema: "https://opencode.ai/config.json",
  provider: { fake: { npm: "@ai-sdk/openai-compatible", name: "Fake", options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "x" }, models: { m: { name: "Fake M", tool_call: true } } } },
  model: "fake/m",
});
