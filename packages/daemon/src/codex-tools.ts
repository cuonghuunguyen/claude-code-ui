// The daemon's tools in a Codex session (docs/spec.md "Codex engine"): Codex gets their definitions with `thread/start` and sends each call back over its pipe.
// Codex passes a call on in every mode, also a read-only one, without a question: only the daemon judges it.
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import type { PermissionMode } from "@claude-ui/protocol";
import type { CodexMapper } from "./codex-parts.ts";
import type { CodexServer } from "./codex-server.ts";
import { toolVerdict, type ToolClass } from "./codex-modes.ts";
import { DAEMON_SERVER, STOPPED_CALL } from "./daemon-mcp.ts";
import { isAside } from "./aside.ts";
import { visualizeSystem } from "./visualize.ts";
import { mcpKeys } from "./opencode-shared.ts";
import { INLINE_STOPPED, INLINE_TOOL } from "./inline-types.ts";
import { READ_TOOLS } from "./orchestration.ts";
import type { Session, SessionOpts } from "./session.ts";

type Json = Record<string, any>;

/** Codex's tool groups and the daemon's server behind each. The key is the name Codex knows: it takes no `-` and reserves `mcp__`. */
const NAMESPACES = {
  orchestration: { key: "orchestration", description: "Tools of claude-ui to start and drive worker sessions." },
  claude_ui: { key: DAEMON_SERVER, description: "Tools of claude-ui: the terminals of this project, inline tasks, a fork of this conversation and scheduled tasks." },
} as const;
export type ToolKey = (typeof NAMESPACES)[keyof typeof NAMESPACES]["key"];
export type ToolServers = Partial<Record<ToolKey, McpServer>>;
/** A session's tools of one group, called without MCP: that protocol drops the result of a call that was stopped. */
export type ToolList = SdkMcpToolDefinition<any>[] | undefined;
type ToolAnswer = { contentItems: { type: "inputText"; text: string }[]; success: boolean };

/** The tools that change nothing beyond the caller's own workers and inline tasks. A tool that is not here is at least `act`. */
const READ_CLASS = new Set([...READ_TOOLS, ...["terminal_list", "terminal_read", "inline_task_output", "inline_task_stop", "schedules_list", "schedule_read"].map((t) => `mcp__${DAEMON_SERVER}__${t}`)]);

/** A group has tools of several settings: a missing one is not told from an unknown one. */
const OFF = "This tool is turned off or unknown in this session.";
const answer = (text: string, success = false): ToolAnswer => ({ contentItems: [{ type: "inputText", text }], success });
/** How long a Stop waits for the calls that work: each says what it did before Codex ends the turn. */
const SETTLE_MS = 1000;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const keyOf = (namespace: unknown): ToolKey | undefined => (typeof namespace === "string" && Object.hasOwn(NAMESPACES, namespace) ? NAMESPACES[namespace as keyof typeof NAMESPACES].key : undefined);

/** The name of a call in claude-ui: Claude's name of the daemon's tool. A tool of another group never looks like one of the daemon's. */
export function toolName(namespace: unknown, tool: unknown): string {
  const key = keyOf(namespace);
  return key ? `mcp__${key}__${tool}` : [namespace, tool].filter(Boolean).join("/");
}

/** A client on a fresh server, for as long as `use` runs. */
async function linked<T>(server: McpServer, use: (client: Client) => Promise<T>): Promise<T> {
  const [here, there] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "claude-ui", version: "1.0.0" });
  try {
    await server.connect(there);
    await client.connect(here);
    return await use(client);
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * What a `thread/start` in `cwd` gets for the daemon's tools and for inline visualizations; `{}` while all are off. Codex keeps them with the thread and takes none later. Every
 * `thread/start` of a session needs them. The user's own developer instructions go first: ours would replace them.
 */
export async function toolParams(server: CodexServer, cwd: string, opts: SessionOpts): Promise<{ dynamicTools?: object[]; developerInstructions?: string }> {
  const servers = opts.daemonTools?.definitions() ?? {};
  const dynamicTools: object[] = [];
  const instructions: string[] = [];
  for (const [name, { key, description }] of Object.entries(NAMESPACES)) {
    const from = servers[key];
    if (!from) continue;
    await linked(from, async (client) => {
      const { tools } = await client.listTools();
      dynamicTools.push({ type: "namespace", name, description, tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description ?? "", inputSchema: t.inputSchema })) });
      instructions.push(client.getInstructions() ?? "");
    });
  }
  const visualize = visualizeSystem(opts.visualizePlugin?.(), "codex");
  if (visualize) instructions.push(visualize);
  if (!instructions.length) return {};
  const { config } = await server.request<{ config?: Json }>("config/read", { cwd });
  return { ...(dynamicTools.length && { dynamicTools }), developerInstructions: [config?.developer_instructions, ...instructions].filter(Boolean).join("\n\n") };
}

type Call = { id: string; key: ToolKey; tool: string; name: string; turn: string | undefined; abort: AbortController; card?: string; /** Set once the tool runs. */ work?: Promise<void>; /** Set once a Stop waits for `work`. */ ending?: Promise<void>; done: (a: ToolAnswer) => void };
type Host = {
  session: Session;
  opts: SessionOpts;
  mapper: CodexMapper;
  /** The session's mode now. */
  mode: () => PermissionMode;
  /** The mode of the turn with this id; undefined unless it runs and nobody stopped it. */
  turnMode: (turnId: string | undefined) => PermissionMode | undefined;
  /** A card was settled. */
  settled: () => void;
};

/** The calls of one session. A call that was refused, stopped or ended does not start later; one that works already says what it did. */
export class ToolCalls {
  /** The servers of the running turn. */
  private keys = new Set<string>();
  private readonly open = new Map<string, Call>();

  constructor(private readonly o: Host) {}

  /** A turn starts: binds the servers that are on to the session, as a query start does for Claude. */
  begin() {
    // Codex copies the tools to a fork: an Aside gets none until it is kept.
    this.keys = new Set(isAside(this.o.opts, this.o.session.id) ? [] : mcpKeys(this.o.opts, this.o.session.id, "codex"));
  }

  /** `item/tool/call` of `threadId`: answered once, now or later. */
  request(p: Json, threadId: string, reply: (result: unknown) => void) {
    const { session, opts } = this.o;
    const id: string = p.callId;
    const refuse = (text: string) => reply(answer(text));
    if (threadId !== session.id) return refuse("A subagent cannot use the tools of claude-ui; let the main thread call them.");
    const key = keyOf(p.namespace);
    if (!key || typeof p.tool !== "string") return refuse("Unknown tool.");
    const tools = this.keys.has(key) && opts.daemonTools?.tools(session.id, key);
    if (!tools || !tools.some((t) => t.name === p.tool)) return refuse(OFF);
    if (this.o.turnMode(p.turnId) === undefined || this.open.has(id)) return refuse("The turn of this call is over.");
    if (!isObject(p.arguments)) return refuse("Invalid input: the arguments must be an object.");
    const call: Call = {
      id, key, tool: p.tool, name: toolName(p.namespace, p.tool), turn: p.turnId, abort: new AbortController(),
      done: (a) => {
        if (this.open.get(id) !== call) return;
        this.open.delete(id);
        reply(a);
      },
    };
    this.open.set(id, call);
    void this.judge(call, p.arguments).catch((err: Error) => call.done(answer(err.message)));
  }

  /** Codex or a Stop ended the call: its card goes, its work is aborted. The promise, for a call that works already: it was answered. */
  end(id: string): Promise<void> | undefined {
    const call = this.open.get(id);
    if (!call) return;
    call.abort.abort();
    if (call.work) return (call.ending ??= this.settle(call, call.work));
    call.done(answer(STOPPED_CALL));
    if (call.card) this.o.session.cancel(call.card, "stopped");
  }

  private async settle(call: Call, work: Promise<void>) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work, new Promise((r) => (timer = setTimeout(r, SETTLE_MS)))]);
    clearTimeout(timer);
    if (this.open.get(call.id) === call) this.say(call, call.name === INLINE_TOOL ? answer(INLINE_STOPPED, true) : answer("The call was stopped while it worked. It may have taken effect: check it, for example with worker_list or terminal_list."));
  }

  /** The turn stopped or ended. The promise, when calls work already: all were answered. */
  endAll(): Promise<unknown> | undefined {
    const ending = [...this.open.keys()].flatMap((id) => {
      this.o.mapper.stop(id);
      return this.end(id) ?? [];
    });
    return ending.length ? Promise.all(ending) : undefined;
  }

  /** The answer of a call that was stopped, also on its card: Codex does not send it back. */
  private say(call: Call, a: ToolAnswer) {
    for (const part of this.o.mapper.answered(call.id, a.contentItems[0]!.text)) this.o.session.emit(part);
    call.done(a);
  }

  /** By both modes as they are now; undefined: the call is over. Asked again after every wait. */
  private verdict(call: Call) {
    const turn = this.open.get(call.id) === call ? this.o.turnMode(call.turn) : undefined;
    if (!turn) return void this.end(call.id);
    const allowed = this.o.opts.toolPolicy?.(call.name, { name: call.key, source: "sdk" }) === "allow";
    const cls: ToolClass = this.o.opts.alwaysAsks?.(call.name, { name: call.key, source: "sdk" }) ? "always" : !allowed ? "ask" : READ_CLASS.has(call.name) ? "read" : "act";
    const verdict = toolVerdict(cls, turn, this.o.mode());
    if (verdict === "decline") this.deny(call, `The permission mode does not allow ${call.name}.`);
    return verdict;
  }

  private deny(call: Call, text: string) {
    for (const part of this.o.mapper.deny(call.id)) this.o.session.emit(part);
    call.done(answer(text));
  }

  private async judge(call: Call, input: Json) {
    const { session, opts } = this.o;
    const source = { name: call.key, source: "sdk" };
    const first = this.verdict(call);
    if (first === "accept") return this.run(call, input);
    if (first !== "ask") return;
    // Over a limit: the tool says so itself, there is nothing to ask.
    if (opts.preflight?.(session.id, call.name, input, source) !== undefined) return this.run(call, input);
    const card = await Promise.resolve(opts.permissionCard?.(session.id, call.name, input, source)).catch(() => undefined);
    const second = this.verdict(call);
    if (second === "accept") return this.run(call, input);
    if (second !== "ask") return;
    const shown = card?.input ?? input;
    call.card = `codex:${randomUUID()}`;
    session.request({
      part: { type: "permission_request", id: call.card, requestId: call.card, toolUseId: call.id, tool: call.name, input: shown, ...(card?.title && { title: card.title }), ...(card?.details && { details: card.details }), noEdit: true, suggestions: [], settled: false, at: Date.now() },
      onAllow: card?.onAllow,
      reply: (r) => {
        this.o.settled();
        if (r.kind === "deny") return this.deny(call, `The user refused this call.${r.message ? ` The user says: ${r.message}` : ""}`);
        if (r.kind === "expire") return this.deny(call, r.message);
        if (r.kind !== "allow") return this.end(call.id);
        // After `onAllow`, which the session calls right after this: worker_start needs it. The input is the one of the card.
        queueMicrotask(() => void this.allowed(call, shown).catch((err: Error) => call.done(answer(err.message))));
      },
    });
  }

  private async allowed(call: Call, input: Json) {
    const last = this.verdict(call);
    if (last && last !== "decline") await this.run(call, input);
  }

  private run(call: Call, input: Json) {
    return (call.work = this.work(call, input));
  }

  private async work(call: Call, input: Json) {
    const { signal } = call.abort;
    let a: ToolAnswer;
    try {
      const tool = this.o.opts.daemonTools?.tools(this.o.session.id, call.key)?.find((t) => t.name === call.tool);
      if (!tool) return call.done(answer(OFF));
      const r = await tool.handler(input, { signal, _meta: { "claudecode/toolUseId": call.id } });
      a = answer((r.content as Json[]).map((c) => c.text ?? JSON.stringify(c)).join("\n"), !r.isError);
    } catch (err) {
      a = answer((err as Error).message);
    }
    if (!signal.aborted) return call.done(a);
    // Its result says itself that it was stopped, and what it did; the page reads it as JSON.
    if (call.name === INLINE_TOOL) return this.say(call, a);
    this.say(call, a.success ? answer(`The call was stopped, but it had taken effect already. Its result:\n${a.contentItems[0]!.text}`, true) : a);
  }
}
