// The daemon's tools in a Codex session (docs/spec.md "Codex engine"): Codex gets their definitions with `thread/start` and sends each call back over its pipe.
// Codex passes a call on in every mode, also a read-only one, without a question: only the daemon judges it.
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PermissionMode } from "@claude-ui/protocol";
import type { CodexMapper } from "./codex-parts.ts";
import type { CodexServer } from "./codex-server.ts";
import { toolVerdict, type ToolClass } from "./codex-modes.ts";
import { DAEMON_SERVER } from "./daemon-mcp.ts";
import { mcpKeys } from "./opencode-shared.ts";
import { MAX_WAIT_MS, READ_TOOLS } from "./orchestration.ts";
import type { Session, SessionOpts } from "./session.ts";

type Json = Record<string, any>;

/** Codex's tool groups and the daemon's server behind each. The key is the name Codex knows: it takes no `-` and reserves `mcp__`. */
const NAMESPACES = {
  orchestration: { key: "orchestration", description: "Tools of claude-ui to start and drive worker sessions." },
  claude_ui: { key: DAEMON_SERVER, description: "Tools of claude-ui for the terminals of this project." },
} as const;
export type ToolKey = (typeof NAMESPACES)[keyof typeof NAMESPACES]["key"];
export type ToolServers = Partial<Record<ToolKey, McpServer>>;
type ToolAnswer = { contentItems: { type: "inputText"; text: string }[]; success: boolean };

/** The tools that change nothing beyond the caller's own workers. A tool that is not here is at least `act`. */
const READ_CLASS = new Set([...READ_TOOLS, ...["terminal_list", "terminal_read"].map((t) => `mcp__${DAEMON_SERVER}__${t}`)]);

const answer = (text: string, success = false): ToolAnswer => ({ contentItems: [{ type: "inputText", text }], success });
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
 * What a `thread/start` in `cwd` gets for the daemon's tools; `{}` while all are off. Codex keeps them with the thread and takes none later. Every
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
  if (!dynamicTools.length) return {};
  const { config } = await server.request<{ config?: Json }>("config/read", { cwd });
  return { dynamicTools, developerInstructions: [config?.developer_instructions, ...instructions].filter(Boolean).join("\n\n") };
}

async function runTool(server: McpServer, name: string, args: Json, signal: AbortSignal): Promise<ToolAnswer> {
  return linked(server, async (client) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { signal, timeout: MAX_WAIT_MS + 60_000 });
    return answer((r.content as Json[]).map((c) => c.text ?? JSON.stringify(c)).join("\n"), !r.isError);
  });
}

type Call = { id: string; key: ToolKey; tool: string; name: string; turn: string | undefined; abort: AbortController; card?: string; done: (a: ToolAnswer) => void };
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

/** The calls of one session. A call that was refused, stopped or ended never runs later. */
export class ToolCalls {
  /** The servers of the running turn. */
  private keys = new Set<string>();
  private readonly open = new Map<string, Call>();

  constructor(private readonly o: Host) {}

  /** A turn starts: binds the servers that are on to the session, as a query start does for Claude. */
  begin() {
    this.keys = new Set(mcpKeys(this.o.opts, this.o.session.id, "codex"));
  }

  /** `item/tool/call` of `threadId`: answered once, now or later. */
  request(p: Json, threadId: string, reply: (result: unknown) => void) {
    const { session, opts } = this.o;
    const id: string = p.callId;
    const refuse = (text: string) => reply(answer(text));
    if (threadId !== session.id) return refuse("A subagent cannot use the tools of claude-ui; let the main thread call them.");
    const key = keyOf(p.namespace);
    if (!key || typeof p.tool !== "string") return refuse("Unknown tool.");
    if (!this.keys.has(key) || !opts.daemonTools?.server(session.id, key)) return refuse("These tools are turned off for this session.");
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

  /** Codex or a Stop ended the call: its card goes, its work is aborted. */
  end(id: string) {
    const call = this.open.get(id);
    if (!call) return;
    call.done(answer("The call was stopped."));
    call.abort.abort();
    if (call.card) this.o.session.cancel(call.card, "stopped");
  }

  /** The turn stopped or ended. */
  endAll() {
    for (const id of [...this.open.keys()]) {
      this.o.mapper.stop(id);
      this.end(id);
    }
  }

  /** By both modes as they are now; undefined: the call is over. Asked again after every wait. */
  private verdict(call: Call) {
    const turn = this.open.get(call.id) === call ? this.o.turnMode(call.turn) : undefined;
    if (!turn) return void this.end(call.id);
    const allowed = this.o.opts.toolPolicy?.(call.name, { name: call.key, source: "sdk" }) === "allow";
    const cls: ToolClass = !allowed ? "ask" : READ_CLASS.has(call.name) ? "read" : "act";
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
      part: { type: "permission_request", id: call.card, requestId: call.card, toolUseId: call.id, tool: call.name, input: shown, ...(card?.title && { title: card.title }), noEdit: true, suggestions: [], settled: false, at: Date.now() },
      onAllow: card?.onAllow,
      reply: (r) => {
        this.o.settled();
        if (r.kind === "deny") return this.deny(call, `The user refused this call.${r.message ? ` The user says: ${r.message}` : ""}`);
        if (r.kind !== "allow") return this.end(call.id);
        // After `onAllow`, which the session calls right after this: worker_start needs it. The input is the one of the card.
        queueMicrotask(() => {
          const last = this.verdict(call);
          if (last && last !== "decline") void this.run(call, shown);
        });
      },
    });
  }

  private async run(call: Call, input: Json) {
    const server = this.o.opts.daemonTools?.server(this.o.session.id, call.key);
    if (!server) return call.done(answer("These tools are turned off for this session."));
    call.done(await runTool(server, call.tool, input, call.abort.signal).catch((err: Error) => answer(err.message)));
  }
}
