// A generic SDK query() player for the conformance suite: answers each input message with the next turn (up to a `result`) of a recorded Claude fixture.
// fake-query.ts is hard-wired to one fixture and to hand-built queries; this takes any recording of packages/protocol/test/fixtures.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fakeUsage } from "../fake-query.ts";
import type { CanUseTool, SDKMessage, SDKUserMessage, SlashCommand } from "@anthropic-ai/claude-agent-sdk";

/** A line of the recorder (scripts/record-fixture.ts) that is not an SDK message: the engine asked `canUseTool`, the recorder pressed Stop, or it sent a steering message. */
export type RecorderLine = { type: "__can_use_tool"; toolName: string; toolUseID: string; input: Record<string, unknown>; reply: { behavior: "allow" | "deny" } } | { type: "__action"; action: "interrupt" | "steer" };
type Line = SDKMessage | RecorderLine;

/** The built-ins `supportedCommands()` of Claude Code 2.1.358 lists with an empty config folder (names and aliases only). */
const COMMANDS = JSON.parse(readFileSync(new URL("./claude-commands.json", import.meta.url), "utf8")) as SlashCommand[];

export function fixtureTurns(file: URL): Line[][] {
  const turns: Line[][] = [[]];
  for (const line of readFileSync(file, "utf8").trim().split("\n")) {
    const m = JSON.parse(line) as Line;
    turns.at(-1)!.push(m);
    if (m.type === "result") turns.push([]);
  }
  return turns.filter((t) => t.length > 0);
}

/** What the player answers a file rewind with: `changed` are the files a rewind restores (none = a checkpoint with no change); `rewound` hears every `rewindFiles` call. */
export type RewindHooks = { changed?: string[]; rewound?: (userMessageId: string, dryRun: boolean) => void };

/** `query` option of a Session: turn n of the fixture answers the n-th prompt. */
export const fixtureQuery = (file: URL, rewind: RewindHooks = {}) => {
  const turns = fixtureTurns(file);
  return ({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage> | string; options?: { canUseTool?: CanUseTool } }) => {
    // The recorder's Stop: the turn goes on after the engine called interrupt().
    let interrupted!: () => void;
    const stopPressed = new Promise<void>((r) => (interrupted = r));
    // close() ends the wait for the next prompt, as the real query ends when its input closes: the Session's close() waits for the loop.
    let stop!: () => void;
    const stopped = new Promise<{ done: true; value: undefined }>((r) => (stop = () => r({ done: true, value: undefined })));
    // A prompt text is a one-shot run (an inline task): its one turn plays at once and the query ends after it.
    const input = typeof prompt === "string" ? undefined : prompt[Symbol.asyncIterator]();
    const q = (async function* () {
      let n = 0;
      // The messages of the engine the CLI took while a turn ran (steering): the echoes of the recording (`isReplay`) carry their uuids, in order, as the engine matches an echo by uuid.
      const taken: SDKUserMessage[] = [];
      let echoes = 0;
      let carry: Promise<IteratorResult<SDKUserMessage> | { done: true; value: undefined } | undefined> | undefined;
      let steering: Promise<IteratorResult<SDKUserMessage> | { done: true; value: undefined } | undefined> | undefined;
      // A turn the CLI starts by itself (a fork run or a background task ends: its first message belongs to a subagent or is a task notice) plays without input.
      const unprompted = (t: Line[] | undefined) => {
        const first = t?.[0] as { type: string; parent_tool_use_id?: string | null; subtype?: string } | undefined;
        return !!first && (!!first.parent_tool_use_id || (first.type === "system" && String(first.subtype).startsWith("task_")));
      };
      for (;;) {
        // The turn after an unprompted one needs no input: the CLI starts it itself.
        const self = n > 0 && unprompted(turns[n]);
        const next = self ? { done: false as const, value: { shouldQuery: true } as SDKUserMessage } : input ? await Promise.race([carry ?? input.next(), stopped]).finally(() => (carry = undefined)) : n === 0 ? { done: false as const, value: { shouldQuery: true } as SDKUserMessage } : { done: true as const, value: undefined };
        if (!next || next.done) return;
        const m = next.value;
        if (m.shouldQuery === false) {
          // A transcript append (bash mode: the CLI is told of the command, no turn): init, the replay echo, an empty result.
          yield { type: "system", subtype: "init", uuid: randomUUID(), session_id: "x" } as never;
          yield { ...m, session_id: "x", isReplay: true } as never;
          yield { type: "result", subtype: "success", uuid: randomUUID(), session_id: "x", is_error: false, duration_ms: 1, total_cost_usd: 0, result: "", usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] } as never;
          continue;
        }
        if (!self) taken.push(m);
        const turn = turns[n++];
        if (!turn) throw new Error(`fixture has no turn ${n}`);
        for (const line of turn) {
          if (line.type === "__can_use_tool") {
            // The scenario answers; the answer must be the recorded one, else the recorded rest of the turn would not follow.
            if (!options?.canUseTool) throw new Error("the fixture asks canUseTool, the query has none");
            const opts: Parameters<CanUseTool>[2] = { signal: new AbortController().signal, suggestions: [], toolUseID: line.toolUseID, requestId: randomUUID() } as Parameters<CanUseTool>[2];
            const got = await options.canUseTool(line.toolName, line.input, opts);
            if (!got) throw new Error(`${line.toolName}: the engine gave no answer to canUseTool`);
            if (got.behavior !== line.reply.behavior) throw new Error(`${line.toolName}: the engine answered ${got.behavior}, the recording continues after ${line.reply.behavior}`);
          } else if (line.type === "__action") {
            // The engine's steering message: the CLI reads it while the turn runs (here: while the recorded request waits for the engine's answer), and echoes it later.
            if (line.action === "steer") steering = Promise.race([input?.next(), stopped]);
            else if (line.action === "interrupt") {
              // A message the engine sent while the turn was held (steering) is read by the CLI into the interrupted turn: it starts no turn of its own. One that comes after the Stop is the next prompt.
              carry ??= Promise.race([input?.next(), stopped]);
              await Promise.race([stopPressed, stopped]);
              let early: unknown;
              void carry.then((v) => (early = v));
              await new Promise((r) => setTimeout(r, 0));
              if (early && !(early as { done?: boolean }).done) carry = undefined;
            }
            else throw new Error(`unknown recorder action ${(line as { action: string }).action}`);
          } else if (line.type === "user" && "isReplay" in line && line.isReplay && (steering || taken[echoes])) {
            if (steering) {
              const steer = await steering;
              steering = undefined;
              if (!steer || steer.done) return;
              taken.push(steer.value);
            }
            // The echo of the engine's own message: the uuid of the message the engine sent.
            yield { ...line, uuid: taken[echoes++]!.uuid } as never;
          } else yield line;
        }
      }
    })();
    return Object.assign(q, {
      rewindFiles: async (id: string, o?: { dryRun?: boolean }) => {
        rewind.rewound?.(id, !!o?.dryRun);
        const files = rewind.changed ?? [];
        return { canRewind: true, filesChanged: files, insertions: files.length, deletions: 0 };
      },
      setModel: async () => {},
      setPermissionMode: async () => {},
      applyFlagSettings: async () => {},
      supportedModels: async () => [],
      supportedCommands: async () => COMMANDS,
      getContextUsage: async () => fakeUsage,
      interrupt: async () => interrupted(),
      close: stop,
    });
  };
};
