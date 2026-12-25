// Switches that change at the click and save in the background (the MCP, skills and plugins dialogs).
export type RowNote = { kind: "error" | "warning"; text: string };
export type SaveResult<R> = { ok: true; reply: R } | { ok: false; error: Error };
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
    clearNotes: () => (notes = new Map()),
    get wanted() {
      return wanted;
    },
    get notes() {
      return notes;
    },
  };
}
