# Scheduled tasks

A scheduled task starts a new session with a saved prompt at the times you set, with no browser open. Use it for work that repeats, for example triage of new issues each morning.

## Create a task

1. Open **Scheduled** in the sidebar (or the command palette: "Open Scheduled").
2. Press **New task**. Enter a name and a prompt, and pick a project.
3. **Run in**: the main checkout, or a new worktree for each run (git projects only).
4. **Schedule**: Hourly, Daily, Weekdays, Weekly, One time, Manual or Custom (a 5-field cron expression). The form shows the next three times.
5. Engine, model, effort and permission mode are optional; unset ones follow the project.

## Follow the runs

Each task lists its history: time, trigger, outcome and, for a skipped, failed or caught-up run, the reason. A run with a session opens it. **Run now** starts a run at once; **Pause** stops the schedule until **Resume**. A run that asks for permission shows **Needs you**. Without an answer, the request is denied after the permission timeout (**Advanced**; default 30 minutes, 0 waits without limit).

## The computer must be awake

Tasks run only while this computer is on and awake. A missed time runs once after it wakes (up to 7 days late). **Keep computer awake** holds the computer awake only while a session runs.
