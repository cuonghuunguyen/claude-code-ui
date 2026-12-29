# Scheduled tasks are a store of our own

A **Scheduled task** and its **Scheduled runs** have no home in any transcript: a task exists before its first session and after its last one is deleted. This is the third exception to ADR 0001, after `sessions.json` and Local history (ADR 0010).

Two JSON files in the config dir that all daemons of one user share: `scheduled-tasks.json` (the tasks) and `scheduled-runs.json` (per task: how far its due times are handled, the last run, the records), written under one lock file, `scheduled-tasks.lock`.

## Why

- A due time must run once, also with several daemons on one folder. The claim of a due time (read, check, write) happens in one lock.
- A change whose save fails is dropped, not kept in memory: a run whose claim is not on disk must not start.

## The machine of the folder owns the task

A task for a project of a Side (WSL, Docker, SSH) is stored and run by the Daemon there. The Hub forwards requests and shows the tasks of all Sides.

- A Side is a full Hub (ADR 0009) with the folder, git, engines, settings and scheduler of its machine, so its tasks also run while the Hub is away.
- A Side says with the capability `schedules` that it takes tasks from a Hub. A schema change instead would cut off every other function of an older Side.
- A Side's change message reaches the Hub's browsers only, not Hubs that are attached to the Hub: two machines attached to each other would pass it on in a loop.
- The Hub keeps a copy of each Side's list in a file of its own, to show it while the Side is away and to tell the user what happened meanwhile. The scheduler does not read that file: a copy cannot start a run.
- Rejected: the Hub keeps the schedule and starts sessions on the Side, as for workers (ADR 0020). One list, but every run would need the connection, and the Hub would have to follow runs across a drop.
- Accepted limit: a Daemon that an attach started still ends after its grace period, also with enabled tasks, and nothing starts it again after a reboot. Missed times are caught up after the next attach. A Hub the user started on that machine keeps the times.

## Considered options

- **SQLite**: transactions instead of a lock file, but a native dependency or `node:sqlite` (not in every supported Node) for at most 100 tasks of 100 records.
- **The transcript of a session**: a task is not a session, and a deleted session must not delete the schedule.

## Consequences

- No migration step: unknown fields, schedule kinds, targets and outcomes are kept as they are, so a newer daemon on the same folder extends the records.
- A run is claimed with the daemon's pid. A dead daemon's pid used by another program keeps its run "active" until a restart of the computer, as for interrupted turns (`turn-marks.ts`).
