# Scheduled tasks

A scheduled task starts a new session with a saved prompt, or continues an existing one, at the times you set, with no browser open. Use it for work that repeats, for example triage of new issues each morning.

![The Scheduled page: three tasks, one selected with its next runs and run history](/screenshots/scheduled.png)

## Create a task

1. Open **Scheduled** in the sidebar (or the command palette: "Open Scheduled"), or run **New scheduled task** in the command palette.
2. Press **New task**. Enter a name and a prompt, and pick a project.
3. **Run in**: the main checkout, a new worktree for each run (git projects only), or an existing session.
4. **Schedule**: Hourly, Daily, Weekdays, Weekly, One time, Manual or Custom (a 5-field cron expression). The form shows the next three times.
5. Engine, model, effort and permission mode are optional; unset ones follow the project.

A cron schedule can have an end time (**Ends**): no run starts at or after it.

## Ask in a session

Say it in any session, for example "Every weekday at 9 triage new issues". The agent writes the task and shows it on a card: project, schedule, next run, permission mode and the whole prompt. Nothing is saved until you allow it. The card appears for every change, also in bypass mode.

- Only tasks of the session's own project.
- The permission mode of the task is never above the session's.
- A session that a schedule started cannot change tasks.
- In a session on a Side (WSL, Docker, SSH), the task belongs to that computer and runs there.
- This is not `/loop` (stops with the conversation) and not `/schedule` (runs in the cloud).

## Continue an existing session

Pick **Existing session**, or use **Schedule in this session** in the session's menu. Each run adds a turn to that session with its own engine, model, effort and permission mode, so it keeps the earlier context. A run is skipped while the session works or waits for you. Deleting or archiving the session pauses the task and shows why.

## Work across several projects

Pick **Assistant** as the project. Each run is a new [Assistant](assistant) session, so one task can look at several projects, for example "Check the open pull requests and the last builds of *shop* and *billing*, and tell me what needs me".

- Name the projects in the prompt, and what to do there.
- The run reaches only projects with **Assistant access** (Project settings).
- Starting a session in a project asks for permission like any other action. With nobody there it is denied after the permission timeout; choose a permission mode that fits the task.
- You can also ask the Assistant to create such a task.

## Follow the runs

Each task lists its history: time, trigger, outcome and, for a skipped, failed or caught-up run, the reason. A run with a session opens it. **Run now** starts a run at once; **Pause** stops the schedule until **Resume**. A run that asks for permission shows **Needs you**. Without an answer, the request is denied after the permission timeout (**Advanced**; default 30 minutes, 0 waits without limit).

### Notifications

**Notify when a run ends** is on by default. You then get a desktop notification also when desktop notifications are off in Settings, and the card in the app stays until you close it. A browser with push on gets a push instead. Runs with nothing to report stay silent.

Turned off, a finished run sends nothing. A failed run, a paused task and a permission request still follow Settings.

## On another computer (WSL, Docker, SSH)

Pick a project of a Side. The task is stored and run by Claude UI there, so it runs also while this computer is off, as long as Claude UI there runs. The Scheduled page lists all tasks together and names the computer of each.

- Claude UI that was started from this computer stops when it is idle and no computer is connected. A missed time runs once after the next connection (up to 7 days late). To keep the times, start Claude UI on that machine yourself.
- While the Side is not connected, its tasks are read-only and dated; **Connect** makes them live. After the reconnect you get a notification for a failed run, a paused task or a session that waits for you.
- A Side with an older Claude UI cannot take tasks: update it.

## The computer must be awake

Tasks run only while their computer is on and awake. A missed time runs once after it wakes (up to 7 days late). **Keep computer awake** holds the computer awake only while a session runs.
