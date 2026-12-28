# Scheduled tasks are a store of our own

A **Scheduled task** and its **Scheduled runs** have no home in any transcript: a task exists before its first session and after its last one is deleted. This is the third exception to ADR 0001, after `sessions.json` and Local history (ADR 0010).

Two JSON files in the config dir that all daemons of one user share: `scheduled-tasks.json` (the tasks) and `scheduled-runs.json` (per task: how far its due times are handled, the last run, the records), written under one lock file, `scheduled-tasks.lock`.

## Why

- A due time must run once, also with several daemons on one folder. The claim of a due time (read, check, write) happens in one lock.
- A change whose save fails is dropped, not kept in memory: a run whose claim is not on disk must not start.

## Considered options

- **SQLite**: transactions instead of a lock file, but a native dependency or `node:sqlite` (not in every supported Node) for at most 100 tasks of 100 records.
- **The transcript of a session**: a task is not a session, and a deleted session must not delete the schedule.

## Consequences

- No migration step: unknown fields, schedule kinds, targets and outcomes are kept as they are, so a newer daemon on the same folder extends the records.
- A run is claimed with the daemon's pid. A dead daemon's pid used by another program keeps its run "active" until a restart of the computer, as for interrupted turns (`turn-marks.ts`).
