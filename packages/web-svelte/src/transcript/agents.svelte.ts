import type { SessionState, ToolStatus } from "@claude-ui/protocol";
import { STATUS_KEY, WORKER_KEY } from "@web/agents-runs.ts";
import { t } from "@/lib/runes/i18n.svelte";

export const statusLabel = (s: ToolStatus) => t(STATUS_KEY[s]);
export const workerLabel = (s: SessionState) => t(WORKER_KEY[s]);

// Replaces useNow of agents.tsx: now, re-read every second while `live()`: running durations count up.
export function now(live: () => boolean): { readonly current: number } {
  let value = $state(Date.now());
  $effect(() => {
    if (!live()) return;
    value = Date.now();
    const timer = setInterval(() => (value = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  return {
    get current() {
      return value;
    },
  };
}
