// A module without imports: opencode-shared.ts needs the value, and an import of orchestration.ts would close an import cycle.
/** The longest one `worker_wait` (and the assistant's `session_wait`) waits. */
export const MAX_WAIT_MS = 30 * 60_000;
