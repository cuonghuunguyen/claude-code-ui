// What the Scheduled page needs from the shell: its refetch counter and a session asking for its task.
import { SCHEDULED_TAB } from "@web/tabs.ts";
import type { App, ScheduledAsk, ScheduledSlice } from "./app-types.ts";

export function createScheduled(app: App): ScheduledSlice {
  let rev = $state(0);
  let asked = $state.raw<ScheduledAsk>();
  // A new `n` each time: the same task or session can be asked twice.
  const ask = (a: Omit<ScheduledAsk, "n">) => {
    asked = { ...a, n: (asked?.n ?? 0) + 1 };
    app.ws.open(SCHEDULED_TAB);
  };
  return {
    get rev() {
      return rev;
    },
    bump: () => void (rev += 1),
    get asked() {
      return asked;
    },
    show: (id) => ask({ id }),
    create: () => ask({}),
    scheduleIn(sessionId) {
      const s = app.conn.list.find((x) => x.id === sessionId);
      if (s) ask({ session: { id: s.id, cwd: s.cwd } });
    },
  };
}
