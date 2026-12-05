// Pure parts of retry-row.tsx (shared with the Svelte port).

/** Whole seconds to `next` (rounded up, so "1s" shows until it starts), or "now" when it is due or unknown. */
export function retryCountdown(next: number | undefined, now: number): { seconds: number } | "now" {
  if (next === undefined) return "now";
  const seconds = Math.ceil((next - now) / 1000);
  return seconds > 0 ? { seconds } : "now";
}

/** 4 -> "4s", 65 -> "1m 05s", 3720 -> "1h 02m". */
export function retryTime(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${pad(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${pad(Math.floor((seconds % 3600) / 60))}m`;
}
