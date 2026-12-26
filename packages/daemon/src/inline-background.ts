// The background inline tasks of one session (docs/spec.md "Inline tasks", "Background run"): the running ones and the ended ones that stay readable. Shared by OpenCode 2 and Codex.
// How a run works, and how its end reaches the card and the model, is the engine's.
import { INLINE_ENDED_KEEP, INLINE_ENDED_KEEP_MS, type InlineProgress, type InlineResult, type InlineTaskOutput } from "./inline-types.ts";

export type BackgroundRun = {
  title: string;
  startedAt: number;
  /** As asked for; the run can know a better name. */
  model: string;
  /** Its own abort: the signal of the call ends with the call. */
  ac: AbortController;
  /** Close or /clear stopped it: the model is not told. */
  silent?: true;
  /** A stop (card, model) came: a run that is already finishing and ends `done` still ends stopped. */
  stopRequested?: true;
  /** Once it works. */
  progress?: () => InlineProgress;
};

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export class InlineBackground<R extends BackgroundRun = BackgroundRun> {
  private readonly running = new Map<string, R>();
  private readonly ended = new Map<string, { title: string; result: InlineResult; steps: string[]; at: number }>();

  get size() {
    return this.running.size;
  }
  has = (id: string) => this.running.has(id);
  runs = (): [string, R][] => [...this.running];

  /** Starts `work` as run `id`. A failure is its result. `over` gets the result when the run no longer counts as running. */
  start(id: string, run: R, work: (run: R) => Promise<InlineResult>, over: (r: InlineResult) => void): Promise<InlineResult> {
    this.running.set(id, run);
    return work(run)
      .catch((e: unknown): InlineResult => ({ status: "error", error: (e as Error).message || String(e), text: "", model: run.model, turns: 0, tokens: { ...NO_TOKENS }, filesChanged: [], durationMs: Date.now() - run.startedAt }))
      .then((r) => {
        const result: InlineResult = run.stopRequested && r.status !== "stopped" && r.status !== "limit" ? { ...r, status: "stopped" } : r;
        this.running.delete(id);
        this.ended.set(id, { title: run.title, result, steps: run.progress?.().steps ?? r.steps ?? [], at: Date.now() });
        while (this.ended.size > INLINE_ENDED_KEEP) this.ended.delete(this.ended.keys().next().value!);
        over(result);
        return r;
      });
  }

  /** `inline_task_output`: the progress of a running run, or the result of one that ended less than an hour ago (the last 20). */
  output(id: string): InlineTaskOutput | undefined {
    const b = this.running.get(id);
    if (b) return { status: "running", title: b.title, ...(b.progress?.() ?? { model: b.model, turns: 0, tokens: { ...NO_TOKENS }, steps: [] }), durationMs: Date.now() - b.startedAt };
    const e = this.ended.get(id);
    if (!e) return undefined;
    if (Date.now() - e.at > INLINE_ENDED_KEEP_MS) return this.ended.delete(id), undefined;
    const r = e.result;
    return { status: r.status, title: e.title, model: r.model, turns: r.turns, tokens: r.tokens, durationMs: r.durationMs, steps: e.steps, result: r };
  }

  /** `inline_task_stop`, Stop on the card: stops a running run; an ended one reports its status. */
  stop(id: string): { status: string; ended?: true } | undefined {
    const b = this.running.get(id);
    if (b) {
      b.stopRequested = true;
      b.ac.abort();
      return { status: "stopped" };
    }
    const e = this.output(id);
    return e && { status: e.status, ended: true };
  }

  /** Close and /clear: every run stops, and the model is not told. */
  stopSilently() {
    for (const b of this.running.values()) ((b.silent = true), b.ac.abort());
  }
}
