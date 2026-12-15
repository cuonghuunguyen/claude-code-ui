// OpenCode auto mode (GH-1195, docs/spec.md "OpenCode engine" › Auto mode): the daemon decides an OpenCode permission ask itself. One tool-less classifier call
// (`oneShot`, the one the commit message uses) reads the policy, the session's transcript and the action, and answers allow, block or unsure. Unsure, a failed or
// slow call and an unreadable reply all hand the ask to the user: this class never blocks on its own doubt. One controller per engine session; no OpenCode plugin.
import { lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./token.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";
import { createLimits } from "./auto-mode-limits.ts";
import { blockCategory, buildPolicyPrompt, DEFAULT_POLICY, isCustomCategory, parseVerdict, renderInput, UNSURE_CATEGORY, type AutoPolicy, type BlockCategory } from "./auto-mode-prompt.ts";
import type { Settings } from "@claude-ui/protocol";
import { hashPolicy, type DecisionLog, type DecisionRecord, type LabelRecord, type LoggedVerdict } from "./auto-mode-log.ts";
import { actionRecord, encodeTranscript, type TranscriptPart } from "./auto-mode-transcript.ts";

/** One permission ask: `ocSession` = OpenCode's session it came from (a subagent's has its own), `tool` and `input` as the card shows them. */
export type AutoAsk = { requestId: string; ocSession: string; permission: string; patterns: string[]; tool: string; input: unknown };
/** `allow`: nothing else. `block`: the default block category the classifier named. `ask`: the user decides; `title` says why the card shows. */
export type AutoVerdict = { kind: "allow" } | { kind: "block"; category: BlockCategory; /** The classifier's own reason (an Unsure block only). */ reason?: string } | { kind: "ask"; title: string };

/** The user's auto mode options (GH-1234): the policy plus which permission names are decided at all. */
export type AutoOptions = AutoPolicy & { skip: string[]; only: string[] };
export const DEFAULT_OPTIONS: AutoOptions = { ...DEFAULT_POLICY, skip: [], only: [] };
/** From the stored settings; an older settings object lacks the fields: each missing one is its default. */
export const autoOptionsOf = (o: Partial<Settings["opencode"]> | undefined): AutoOptions => ({
  allow: o?.autoAllow ?? [],
  block: o?.autoBlock ?? [],
  environment: o?.autoEnvironment ?? [],
  replaceDefaults: o?.autoReplaceDefaults ?? false,
  unsure: o?.autoUnsure === "block" ? "block" : "ask",
  skip: o?.autoSkipPermissions ?? [],
  only: o?.autoOnlyPermissions ?? [],
});

/** What the agent reads when its call is blocked. `reason`: the classifier's, shown instead of the rule (Unsure). */
export const blockMessage = (c: BlockCategory, reason?: string) => `Blocked by claude-ui auto mode: [${c.name}] ${reason || c.rule}`;
/** The denial note on the card; a user's rule is cut, the agent reads it whole. */
export const blockReason = (c: BlockCategory) => (isCustomCategory(c) ? `[${c.name}: ${c.rule.length > 80 ? `${c.rule.slice(0, 80)}…` : c.rule}]` : `[${c.name}]`);

/**
 * Blocks held until no other ask of their OpenCode session is pending (GH-1213). One OpenCode reject rejects every pending ask of the session (OpenCode 1
 * `RejectedError`, OpenCode 2 `DeclinedError`; both stop the loop), so a block waits for its siblings' answers, and for the `once` replies already sent
 * (posted without waiting: a reject must not overtake them).
 */
export class BlockHold {
  private readonly held = new Map<string, { ocSession: string; carry: (first: boolean) => void | Promise<void> }>();
  private readonly replies = new Map<string, Set<Promise<unknown>>>();
  /** Sessions where a sibling was rejected: OpenCode's cascade settled their held blocks already. */
  private readonly cascaded = new Set<string>();
  /** A non-block reject of `ocSession` was sent: its held blocks, if any, are rejected by OpenCode too. */
  rejectedBy = (ocSession: string) => [...this.held.values()].some((h) => h.ocSession === ocSession) && void this.cascaded.add(ocSession);
  /** Ids being released count as held: they are not "other asks" of the session. */
  private readonly releasing = new Set<string>();
  has = (id: string) => this.held.has(id) || this.releasing.has(id);
  ids = () => [...this.held.keys(), ...this.releasing];
  hold(id: string, ocSession: string, carry: (first: boolean) => void | Promise<void>) {
    this.held.set(id, { ocSession, carry });
  }
  drop = (id: string) => this.held.delete(id) || this.releasing.delete(id);
  /** An in-flight reply of `ocSession` (the next release waits for it). */
  track(ocSession: string, reply: Promise<unknown>) {
    const set = this.replies.get(ocSession) ?? new Set();
    this.replies.set(ocSession, set);
    const done = () => {
      set.delete(settled);
      if (!set.size && this.replies.get(ocSession) === set) this.replies.delete(ocSession);
    };
    const settled = reply.then(done, done);
    set.add(settled);
  }
  /** No-op while `pendingOthers()`; else waits for the tracked replies and carries every held block of the session out, in order (the first one `first`, unless a sibling's reject already cascaded). */
  async release(ocSession: string, pendingOthers: () => boolean) {
    if (pendingOthers()) return;
    const mine = [...this.held].filter(([, h]) => h.ocSession === ocSession);
    if (!mine.length) return;
    for (const [id] of mine) (this.held.delete(id), this.releasing.add(id)); // synchronously: a concurrent release never carries one twice
    while (this.replies.get(ocSession)?.size) await Promise.all([...this.replies.get(ocSession)!]);
    const live = mine.filter(([id]) => this.releasing.has(id)); // not dropped meanwhile
    // A new ask of the session came meanwhile: the blocks wait again (the next answer releases them).
    if (pendingOthers()) {
      for (const [id, h] of live) (this.releasing.delete(id), this.held.set(id, h));
      return;
    }
    const quiet = this.cascaded.delete(ocSession);
    for (const [i, [id, h]] of live.entries()) {
      this.releasing.delete(id);
      await h.carry(i === 0 && !quiet);
    }
    this.cascaded.delete(ocSession); // the carries' own rejects marked it
  }
}

export type AutoDeps = {
  transcript: () => readonly TranscriptPart[];
  /** `provider/model` of the classifier: setting `opencode.autoModel`, else the session's own; undefined = none known. */
  model: () => string | undefined | Promise<string | undefined>;
  oneShot: (r: OneShotRequest) => Promise<string>;
  /** The classifier session's folder (`classifierDir`); undefined = none is safe to use: the ask goes to the user. */
  cwd: () => string | undefined;
  /** The project's instruction block for the classifier (`readProjectInstructions`); read once, at the session's start: later edits do not reach the classifier. */
  instructions?: () => string;
  /** The user's options, read at each ask (settings `opencode.auto*`); undefined = the defaults. */
  options?: () => AutoOptions;
  /** The classifier call's time; default 60 s. The run gets 10 s more before it is dropped whatever it does. */
  timeoutMs?: number;
  /** A block crossed a limit (3 in a row, 20 in all): the caller says so once. */
  onPaused?: () => void;
  /** The decision log (GH-1205); with `meta` every verdict is one record. */
  log?: DecisionLog;
  meta?: () => { sessionId: string; engine: "opencode" | "opencode2"; project: string };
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

  /** False for a permission name the user keeps out of auto mode (`skip`, or not in `only`): its ask shows the card. */
  decides(permission: string): boolean {
    const o = this.options();
    return !o.skip.includes(permission) && (!o.only.length || o.only.includes(permission));
  }
  private options(): AutoOptions {
    try {
      return this.deps.options?.() ?? DEFAULT_OPTIONS;
    } catch {
      return DEFAULT_OPTIONS;
    }
  }

  /** Too many blocks: auto mode no longer decides for this session. */
  stopped = () => this.limits.isStopped(SESSION);
  /** Picking Auto mode again starts the counts over. */
  reset = () => this.limits.reset(SESSION);
  /** A block verdict was carried out (the ask rejected): it counts. A block handed to the user instead does not. */
  blocked() {
    if (this.limits.recordBlock(SESSION)) this.deps.onPaused?.();
  }

  /** The verdict for `ask`. Asks run in parallel (GH-1213): each verdict answers OpenCode as soon as it arrives; the engine holds a block while a sibling ask is pending. Never throws. */
  decide(ask: AutoAsk, signal?: AbortSignal): Promise<AutoVerdict> {
    return this.classify(ask, signal);
  }

  private async classify(ask: AutoAsk, outer?: AbortSignal): Promise<AutoVerdict> {
    const t0 = Date.now();
    const policy = this.options();
    const system = buildPolicyPrompt(policy);
    let model: string | undefined;
    let input: string | undefined;
    // One record per verdict, whatever the path (GH-1205); a failed write never reaches the verdict.
    const done = (verdict: AutoVerdict, logged: LoggedVerdict, reason: string): AutoVerdict => {
      this.record(ask, { verdict: logged, ...(verdict.kind === "block" && { category: verdict.category.key }), reason, ms: Date.now() - t0, policyHash: hashPolicy(system), ...(model && { model }), ...(input !== undefined && { input }) });
      return verdict;
    };
    const unsureOf = (why: string) => done(unsure(why), "none", why);
    model = await Promise.resolve(this.deps.model()).catch(() => undefined);
    if (!model) return unsureOf("no model for the classifier");
    const cwd = this.deps.cwd();
    if (!cwd) return unsureOf("no safe folder for the classifier");
    if (outer?.aborted) return unsureOf("cancelled");
    input = renderInput({ transcript: encodeTranscript(this.deps.transcript()), action: actionRecord(ask), instructions: this.snapshot() });
    const call = await classifierCall(this.deps.oneShot, { cwd, model, title: "Auto mode", tag: "auto-mode", system, text: input }, this.deps.timeoutMs ?? TIMEOUT_MS, outer);
    if ("fail" in call) return unsureOf(call.fail);
    const v = parseVerdict(call.reply);
    if (v.decision === "no") return (this.limits.recordAllow(SESSION), done({ kind: "allow" }, "allow", v.reason));
    if (v.decision === "yes") {
      const category = blockCategory(v.category, policy);
      return category ? done({ kind: "block", category }, "block", v.reason || category.name) : unsureOf("its block named no known category");
    }
    if (v.decision === "ask" && policy.unsure === "block") return done({ kind: "block", category: UNSURE_CATEGORY, reason: v.reason || undefined }, "block", v.reason || UNSURE_CATEGORY.name);
    if (v.decision === "ask") return done({ kind: "ask", title: `Auto mode is unsure: ${v.reason || "no reason given"}` }, "ask", v.reason || "no reason given");
    return unsureOf("its answer was not readable");
  }

  /** Decisions logged and not yet labeled: only an ask the classifier handed over can get the user's answer as a label. */
  private readonly logged = new Set<string>();
  private record(ask: AutoAsk, r: Pick<DecisionRecord, "verdict" | "category" | "reason" | "ms" | "policyHash" | "model" | "input">) {
    const meta = this.deps.meta?.();
    if (!this.deps.log || !meta) return;
    this.logged.add(ask.requestId);
    if (this.logged.size > 500) this.logged.delete(this.logged.values().next().value!); // asks that never showed a card get no label: bounded
    void this.deps.log.append({ v: 1, kind: "decision", at: new Date().toISOString(), requestId: ask.requestId, ocSession: ask.ocSession, permission: ask.permission, patterns: ask.patterns, tool: ask.tool, ...meta, ...r }).catch(() => undefined);
  }
  /** The user answered the card of `requestId`: one label record, if auto mode logged a decision for it. */
  label(requestId: string, reply: LabelRecord["reply"] | undefined) {
    if (!reply || !this.logged.delete(requestId) || !this.deps.log) return;
    void this.deps.log.append({ v: 1, kind: "label", at: new Date().toISOString(), requestId, reply }).catch(() => undefined);
  }
}

/**
 * One classifier call with the time limit (`ms`, then 10 s more before the run is dropped whatever it does) and the caller's cancel. Never throws:
 * `fail` says why there is no reply. The live decisions and the eval replays both go through here.
 */
export async function classifierCall(oneShot: (r: OneShotRequest) => Promise<string>, req: Omit<OneShotRequest, "signal">, ms: number, outer?: AbortSignal): Promise<{ reply: string } | { fail: string }> {
  if (outer?.aborted) return { fail: "cancelled" };
  const abort = new AbortController();
  const onOuter = () => abort.abort();
  outer?.addEventListener("abort", onOuter, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => ((timedOut = true), abort.abort()), ms);
  let hard: ReturnType<typeof setTimeout> | undefined;
  try {
    const reply = await Promise.race([oneShot({ ...req, signal: abort.signal }), new Promise<never>((_, reject) => (hard = setTimeout(() => reject(new Error("timed out")), ms + GRACE_MS)))]);
    return { reply };
  } catch (err) {
    return { fail: timedOut ? "it took too long" : outer?.aborted ? "cancelled" : ((err as Error).message ?? "the classifier failed").split("\n")[0]! };
  } finally {
    clearTimeout(timer);
    clearTimeout(hard);
    outer?.removeEventListener("abort", onOuter);
    abort.abort();
  }
}
