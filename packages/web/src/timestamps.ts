// Show timestamps (GH-1310): one preference for the whole browser; user messages show the time they were sent (OpenCode's `/timestamps`).

/** Key of the preference; "show" when shown, absent when hidden (the default, as in OpenCode). */
export const TIMESTAMPS_KEY = "claude-ui.timestamps";
const listeners = new Set<() => void>();
// Storage blocked: the choice lasts while the page is open.
let memory = false;

export function loadTimestamps(): boolean {
  try {
    return localStorage.getItem(TIMESTAMPS_KEY) === "show";
  } catch {
    return memory;
  }
}

export function saveTimestamps(on: boolean) {
  memory = on;
  try {
    if (on) localStorage.setItem(TIMESTAMPS_KEY, "show");
    else localStorage.removeItem(TIMESTAMPS_KEY);
  } catch {
    // See `memory`.
  }
  listeners.forEach((l) => l());
}

/** Flips the preference and returns the new value. */
export function toggleTimestamps(): boolean {
  const next = !loadTimestamps();
  saveTimestamps(next);
  return next;
}

export function subscribeTimestamps(l: () => void) {
  listeners.add(l);
  // Another tab of this browser changed it.
  const onStorage = (e: StorageEvent) => (e.key === TIMESTAMPS_KEY || e.key === null) && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** The time of a message: the clock time on the same local day as `now`, else date and time. */
export function stampText(at: number, now = Date.now()): string {
  const d = new Date(at);
  const n = new Date(now);
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}
