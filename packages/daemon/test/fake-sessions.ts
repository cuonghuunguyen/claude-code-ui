// A Sessions module over a test's own Map: what the consumers read of it, plus what the test fakes.
import type { Sessions } from "../src/sessions.ts";

export function fakeSessions(loaded: Map<string, any>, o: { [K in keyof Sessions]?: (...args: any[]) => any } = {}): Sessions {
  return {
    get: (id: string) => loaded.get(id),
    has: (id: string) => loaded.has(id),
    values: () => loaded.values(),
    find: async (id: string) => loaded.get(id),
    open: async (id: string) => (loaded.has(id) ? { session: loaded.get(id) } : {}),
    off: () => undefined,
    held: () => false,
    unload: async (list: { id: string; close(): Promise<void> }[]) => {
      for (const s of list) {
        loaded.delete(s.id);
        await s.close().catch(() => {});
      }
    },
    ...o,
  } as unknown as Sessions;
}
