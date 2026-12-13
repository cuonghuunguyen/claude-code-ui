// OpenCode auto mode (GH-1195, docs/spec.md "OpenCode engine" › Auto mode): the daemon decides an OpenCode permission ask itself. One tool-less classifier call
// (`oneShot`, the one the commit message uses) reads the policy, the session's transcript and the action, and answers allow, block or unsure. Unsure, a failed or
// slow call and an unreadable reply all hand the ask to the user: this class never blocks on its own doubt. One controller per engine session; no OpenCode plugin.
import { lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./token.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";
import { createLimits } from "./auto-mode-limits.ts";
import { buildPolicyPrompt, parseVerdict, renderInput } from "./auto-mode-prompt.ts";
import { actionRecord, encodeTranscript, type TranscriptPart } from "./auto-mode-transcript.ts";

/** One permission ask: `ocSession` = OpenCode's session it came from (a subagent's has its own), `tool` and `input` as the card shows them. */
export type AutoAsk = { requestId: string; ocSession: string; permission: string; patterns: string[]; tool: string; input: unknown };
/** `allow` / `block` carry the classifier's reason (block: never empty). `ask`: the user decides; `title` says why the card shows. */
export type AutoVerdict = { kind: "allow" | "block"; reason: string } | { kind: "ask"; title: string };
export type AutoDeps = {
  transcript: () => readonly TranscriptPart[];
  /** `provider/model` of the classifier: setting `opencode.autoModel`, else the session's own; undefined = none known. */
  model: () => string | undefined | Promise<string | undefined>;
  oneShot: (r: OneShotRequest) => Promise<string>;
  /** The classifier session's folder (`classifierDir`); undefined = none is safe to use: the ask goes to the user. */
  cwd: () => string | undefined;
  /** The project's instruction block for the classifier (`readProjectInstructions`); read once, at the session's start: later edits do not reach the classifier. */
  instructions?: () => string;
  /** The classifier call's time; default 60 s. The run gets 10 s more before it is dropped whatever it does. */
  timeoutMs?: number;
  /** A block crossed a limit (3 in a row, 20 in all): the caller says so once. */
  onPaused?: () => void;
};

/**
 * The folder the classifier's hidden session runs in: an empty folder of the daemon's own (`auto-mode` in its config dir, mode 0700), not the project. OpenCode adds a
 * project's AGENTS.md and instruction files to a session's system prompt; an untrusted repository must not reach the classifier that way, and nobody else may write
 * files there either. Used only when it is a real folder of this user that no one else can write to (else undefined: the ask goes to the user). The user's global
 * OpenCode instructions still apply.
 */
export function classifierDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dir = join(configDir(env), "auto-mode");
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (!st.isDirectory()) return undefined;
    // Windows has no owner or group/other bits to check: the folder is under the user's profile.
    if (process.platform === "win32") return dir;
    if (st.uid !== process.getuid?.() || (st.mode & 0o022) !== 0) return undefined;
    return dir;
  } catch {
    return undefined;
  }
}

const TIMEOUT_MS = 60_000;
const GRACE_MS = 10_000;
const MAX_CONSECUTIVE_BLOCKS = 3;
const MAX_TOTAL_BLOCKS = 20;
const SESSION = "s";
const unsure = (why: string): AutoVerdict => ({ kind: "ask", title: `Auto mode could not decide: ${why}` });

export class AutoMode {
  private readonly limits = createLimits({ maxConsecutiveBlocks: MAX_CONSECUTIVE_BLOCKS, maxTotalBlocks: MAX_TOTAL_BLOCKS });
  private readonly queues = new Map<string, Promise<unknown>>();
  private snap: string | undefined;
  constructor(private readonly deps: AutoDeps) {}

  /** The project instructions as they were when this was first asked (the session's start); the same text for the session's life. */
  snapshot(): string {
    if (this.snap === undefined) {
      try {
        this.snap = this.deps.instructions?.() ?? "";
      } catch {
        this.snap = "";
      }
    }
    return this.snap;
  }

  /** Too many blocks: auto mode no longer decides for this session. */
  stopped = () => this.limits.isStopped(SESSION);
  /** Picking Auto mode again starts the counts over. */
  reset = () => this.limits.reset(SESSION);
  /** A block verdict was carried out (the ask rejected): it counts. A block handed to the user instead does not. */
  blocked() {
    if (this.limits.recordBlock(SESSION)) this.deps.onPaused?.();
  }

  /** The verdict for `ask`. Asks of one OpenCode session run one at a time (OpenCode orders its asks); another session's is not held. Never throws. */
  decide(ask: AutoAsk, signal?: AbortSignal): Promise<AutoVerdict> {
    const run = (this.queues.get(ask.ocSession) ?? Promise.resolve()).then(() => this.classify(ask, signal));
    const tail = run.then(() => undefined, () => undefined);
    this.queues.set(ask.ocSession, tail);
    void tail.then(() => this.queues.get(ask.ocSession) === tail && this.queues.delete(ask.ocSession));
    return run;
  }

  private async classify(ask: AutoAsk, outer?: AbortSignal): Promise<AutoVerdict> {
    const model = await Promise.resolve(this.deps.model()).catch(() => undefined);
    if (!model) return unsure("no model for the classifier");
    const cwd = this.deps.cwd();
    if (!cwd) return unsure("no safe folder for the classifier");
    if (outer?.aborted) return unsure("cancelled");
    const abort = new AbortController();
    const onOuter = () => abort.abort();
    outer?.addEventListener("abort", onOuter, { once: true });
    const ms = this.deps.timeoutMs ?? TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => ((timedOut = true), abort.abort()), ms);
    let hard: ReturnType<typeof setTimeout> | undefined;
    try {
      const text = renderInput({ transcript: encodeTranscript(this.deps.transcript()), action: actionRecord(ask), instructions: this.snapshot() });
      const reply = await Promise.race([
        this.deps.oneShot({ cwd, model, title: "Auto mode", tag: "auto-mode", system: buildPolicyPrompt(), text, signal: abort.signal }),
        new Promise<never>((_, reject) => (hard = setTimeout(() => reject(new Error("timed out")), ms + GRACE_MS))),
      ]);
      const v = parseVerdict(reply);
      if (v.decision === "no") return (this.limits.recordAllow(SESSION), { kind: "allow", reason: v.reason });
      if (v.decision === "yes") return { kind: "block", reason: v.reason || "Blocked by auto mode." };
      if (v.decision === "ask") return { kind: "ask", title: `Auto mode is unsure: ${v.reason || "no reason given"}` };
      return unsure("its answer was not readable");
    } catch (err) {
      return unsure(timedOut ? "it took too long" : outer?.aborted ? "cancelled" : ((err as Error).message ?? "the classifier failed").split("\n")[0]!);
    } finally {
      clearTimeout(timer);
      clearTimeout(hard);
      outer?.removeEventListener("abort", onOuter);
      abort.abort();
    }
  }
}
