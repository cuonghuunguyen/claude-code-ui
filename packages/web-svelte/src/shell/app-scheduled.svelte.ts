// What the Scheduled page needs from the shell: its refetch counter and a session asking for its task.
import { SCHEDULED_TAB } from "@web/tabs.ts";
import type { App, ScheduledSlice } from "./app-types.ts";

export function createScheduled(app: App): ScheduledSlice {
  let rev = $state(0);
  let asked = $state.raw<{ id: string; n: number }>();
  return {
    get rev() {
      return rev;
    },
    bump: () => void (rev += 1),
    get asked() {
      return asked;
    },
    show(id) {
      // A new `n` each time: the same task can be asked twice.
      asked = { id, n: (asked?.n ?? 0) + 1 };
      app.ws.open(SCHEDULED_TAB);
    },
  };
}
