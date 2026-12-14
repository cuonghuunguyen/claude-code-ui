// The turn window of one CLI the holder keeps (docs/spec.md "CLI holder"): the stdout lines a reattaching daemon gets replayed, and the CLI's
// turn state, which the holder's Grace reads. Pure; erasable TypeScript only (the holder runs it with Node's type stripping in a source checkout).

/** Longest window (characters); older lines go and the window reports `truncated` (the transcript still has the complete messages). */
export const WINDOW_CAP = 32 * 1024 * 1024;

export type CliState = "running" | "waiting" | "idle";
export type WindowInfo = { state: CliState; background: boolean; windowStart: number; uuids: string[]; truncated: boolean };

// Requests a new `initialize` hands back (pending lists) or resolves itself (hook callbacks): never replayed.
const REASKED = new Set(["can_use_tool", "request_user_dialog", "hook_callback"]);
const PROMPTS = new Set(["can_use_tool", "request_user_dialog"]);

type Line = { text: string; uuid?: string; request?: string; message?: string; start?: boolean };
type Msg = { type?: unknown; subtype?: unknown; uuid?: unknown; request_id?: unknown; request?: { subtype?: unknown }; response?: { request_id?: unknown }; message?: { id?: unknown }; event?: { type?: unknown; message?: { id?: unknown } }; message_id?: unknown; tasks?: unknown; shouldQuery?: unknown; parent_tool_use_id?: unknown };

const parse = (text: string): Msg | undefined => {
  try {
    const m = JSON.parse(text);
    return m && typeof m === "object" ? m : undefined;
  } catch {
    return undefined;
  }
};
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export class TurnWindow {
  private lines: Line[] = [];
  private size = 0;
  private cut = false;
  private init?: string;
  private readonly cap: number;
  /** Unanswered control requests of the CLI by request id: their subtype. */
  private readonly open = new Map<string, string>();
  private running = false;
  /** The message each stream (main thread, or a subagent's by parent_tool_use_id) streams now: only its message_start names it. */
  private readonly streaming = new Map<string, string>();
  private background = false;
  private start = Date.now();
  private attachedNow = true;
  /** Since when the CLI runs no turn or waits on a prompt (Grace counts from the later of this and the detach). */
  private quietSince = 0;
  private detachedAt = 0;

  constructor(cap = WINDOW_CAP) {
    this.cap = cap;
  }

  /** A line the CLI wrote to its stdout. */
  out(text: string, now = Date.now()) {
    const m = parse(text);
    if (!m) return;
    if (m.type === "control_response") return;
    if (m.type === "control_request") {
      const id = str(m.request_id);
      const sub = str(m.request?.subtype);
      if (id && sub) {
        if (PROMPTS.has(sub) && ![...this.open.values()].some((s) => PROMPTS.has(s))) this.quietSince = now;
        this.open.set(id, sub);
      }
      return this.push({ text, request: id });
    }
    if (m.type === "system" && m.subtype === "init") return void (this.init = text);
    if (m.type === "system" && m.subtype === "background_tasks_changed" && Array.isArray(m.tasks)) {
      this.background = m.tasks.some((t: { ambient?: unknown }) => t?.ambient !== true);
      return;
    }
    if (m.type === "result") {
      this.lines = [];
      this.size = 0;
      this.cut = false;
      this.streaming.clear();
      this.setRunning(false, now);
      this.start = now;
      return;
    }
    if (m.type === "assistant" || m.type === "stream_event") this.setRunning(true, now);
    if (m.type === "assistant") {
      // Its stream events are in this complete line (one line per content block). The message_start of a message still streaming stays:
      // it names the message for the deltas of its next blocks in a replay.
      const id = str(m.message?.id);
      const live = new Set(this.streaming.values());
      if (id) this.drop((l) => l.message === id && !(l.start && live.has(id)));
    }
    let message: string | undefined;
    let start = false;
    if (m.type === "stream_event") {
      const stream = str(m.parent_tool_use_id) ?? "";
      const id = str(m.event?.message?.id);
      if (m.event?.type === "message_start" && id) {
        this.endStream(stream);
        this.streaming.set(stream, id);
        start = true;
      }
      message = str(m.message_id) ?? this.streaming.get(stream);
      if (m.event?.type === "message_stop") this.endStream(stream);
    }
    this.push({ text, uuid: m.type === "stream_event" ? undefined : str(m.uuid), message, start });
  }

  /** A line the daemon wrote to the CLI's stdin. */
  in(text: string, now = Date.now()) {
    const m = parse(text);
    if (!m) return;
    if (m.type === "control_response") {
      const id = str(m.response?.request_id);
      if (!id) return;
      this.open.delete(id);
      this.drop((l) => l.request === id);
      return;
    }
    if (m.type === "user" && m.shouldQuery !== false) {
      if (!this.running && !this.lines.length) this.start = now;
      this.setRunning(true, now);
    }
  }

  /** What a reattaching daemon gets: the kept init line, then the window minus the requests a new initialize redelivers. */
  replay(): string[] {
    const kept = this.lines.filter((l) => !(l.request && REASKED.has(this.open.get(l.request) ?? "")));
    return [...(this.init ? [this.init] : []), ...kept.map((l) => l.text)];
  }

  info(): WindowInfo {
    const waiting = [...this.open.values()].some((s) => PROMPTS.has(s));
    return {
      state: waiting ? "waiting" : this.running ? "running" : "idle",
      background: this.background,
      windowStart: this.start,
      uuids: this.lines.flatMap((l) => (l.uuid ? [l.uuid] : [])),
      truncated: this.cut,
    };
  }

  attached() {
    this.attachedNow = true;
  }

  detached(now = Date.now()) {
    this.attachedNow = false;
    this.detachedAt = now;
  }

  /** Whether the holder ends this CLI: no daemon attached, no running turn or live background task, quiet for `minutes` (0: never). */
  graceDue(now: number, minutes: number) {
    if (this.attachedNow || minutes <= 0) return false;
    const { state, background } = this.info();
    if (background || state === "running") return false;
    return now - Math.max(this.detachedAt, this.quietSince) >= minutes * 60_000;
  }

  /** The stream's message ended: its kept message_start goes. */
  private endStream(stream: string) {
    const id = this.streaming.get(stream);
    if (!id) return;
    this.streaming.delete(stream);
    this.drop((l) => !!l.start && l.message === id);
  }

  private setRunning(on: boolean, now: number) {
    if (this.running && !on) this.quietSince = now;
    this.running = on;
  }

  private push(l: Line) {
    this.lines.push(l);
    this.size += l.text.length;
    while (this.size > this.cap && this.lines.length) {
      this.size -= this.lines.shift()!.text.length;
      this.cut = true;
    }
  }

  private drop(pred: (l: Line) => boolean) {
    const before = this.lines.length;
    this.lines = this.lines.filter((l) => !pred(l) || ((this.size -= l.text.length), false));
    return before !== this.lines.length;
  }
}
