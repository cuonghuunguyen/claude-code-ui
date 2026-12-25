// Switches that change at the click and save in the background (the MCP, skills and plugins dialogs).
/** `wanted`: the value of a save that may still have arrived (`mayHaveSaved`, or unconfirmed); the note goes when a list shows it. */
export type RowNote = { kind: "error" | "warning"; text: string; wanted?: unknown };
export type SaveResult<R> = { ok: true; reply: R } | { ok: false; error: Error };
/** No answer of the daemon (the connection dropped) or a CLI timeout. An answer with another code is a refusal: a list that shows the value then proves nothing (a broken settings file lists the defaults). */
export const mayHaveSaved = (e: Error) => {
  const { code } = e as { code?: string };
  return !code || code === "cli_timeout";
};
type Job<V, R> = { value: V; save: () => Promise<R>; done: (value: V, r: SaveResult<R>) => void };

/** One save per row at a time; clicks during it keep only the last value, which is sent next. Holds the wanted values and the row notes, not the lists. */
export function createSwitchSaves<V, R>() {
  let wanted = $state.raw<ReadonlyMap<string, V>>(new Map());
  let notes = $state.raw<ReadonlyMap<string, RowNote>>(new Map());
  const last = new Map<string, Job<V, R>>();
  const running = new Set<string>();
  const note = (key: string, n?: RowNote) => {
    const m = new Map(notes);
    if (n) m.set(key, n);
    else m.delete(key);
    notes = m;
  };
  /** A list shows this value for the row: the save had arrived after all. */
  const seen = (key: string, value: unknown) => {
    const n = notes.get(key);
    if (n && n.wanted === value) note(key);
  };
  async function set(key: string, job: Job<V, R>) {
    last.set(key, job);
    wanted = new Map(wanted).set(key, job.value);
    note(key);
    if (running.has(key)) return;
    running.add(key);
    for (;;) {
      const sent = last.get(key)!;
      const r: SaveResult<R> = await sent.save().then(
        (reply) => ({ ok: true as const, reply }),
        (error: Error) => ({ ok: false as const, error }),
      );
      const now = last.get(key)!;
      // A later click wants another value: this answer, a failure included, no longer matters.
      if (now.value !== sent.value) continue;
      last.delete(key);
      running.delete(key);
      const m = new Map(wanted);
      m.delete(key);
      wanted = m;
      // The same task: the dialog patches its list before the next render.
      return now.done(now.value, r);
    }
  }
  return {
    set,
    note,
    seen,
    clearNotes: () => (notes = new Map()),
    get wanted() {
      return wanted;
    },
    get notes() {
      return notes;
    },
  };
}
