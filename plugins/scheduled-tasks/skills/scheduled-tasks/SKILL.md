---
name: scheduled-tasks
description: Create, list, change, pause, resume, run or delete a claude-ui scheduled task. Use whenever the user wants work to repeat or to start later ("every weekday at 9", "each night", "on Friday at 5pm") or asks about their scheduled tasks. Comes before the CronCreate tool and before the cloud `schedule` skill.
---
# Scheduled tasks

A scheduled task is a saved prompt, a folder of this project and a schedule. claude-ui starts a new session with the prompt at each due time, with no browser open, while the computer of this session is on and awake.

On another computer than the user's (WSL, Docker, SSH) claude-ui may stop when idle. A time missed then runs after the next connection. Say so when the user expects an exact time there. Its time zone is often UTC: check it with `schedules_list` and pass `timeZone` when the user means another one.

## Which scheduler

- **claude-ui scheduled task** (`schedule_create`): the default for anything that repeats or starts later. It stays after this session ends and runs on the computer of this session.
- **`CronCreate`, `/loop`**: only when the work belongs to this conversation and may stop with it ("check the build every 5 minutes until it is green").
- **`/schedule`** (cloud routines): only when the user asks for the cloud.

## Create a task

1. **When**: turn the words into `schedule`. "Every weekday at 9" = `{kind:"cron", expr:"0 9 * * 1-5"}`; "tomorrow at 14:30" = `{kind:"once", at:"YYYY-MM-DDTHH:mm"}`. Read the present time and the time zone from `schedules_list`. Leave `timeZone` out unless the user names a zone. Ask only when the time is unclear ("in the morning", "regularly"); do not ask for what has a default.
2. **Prompt**: the run is a new session. It has no part of this conversation, and no user is present. Write a prompt that stands alone: the goal, the exact files, commands, repository or links, what to do with the result, and where to stop. Resolve "this", "the bug above" and relative dates. Do not tell it to ask the user.
3. **Nothing to report**: claude-ui already tells every run to end with the line `NOTHING_TO_REPORT` when there is nothing the user must know; such a run stays silent and is archived. Say in the prompt what counts as a finding. Do not repeat the marker rule.
4. **Permission mode** (`mode`): never above this session's own mode; a higher one is lowered. Absent = this session's mode. A request that nobody answers is denied after a time, so pick the lowest mode in which the work can finish: `plan` to read and report, `acceptEdits` to edit files, `auto` for commands without a user.
5. **`newWorktree: true`** when the run changes files or commits; not for work that only reads or reports.
6. `project` only to run in one worktree of this project; absent = the main checkout.

Call `schedule_create` once. The user approves it on a card that shows everything, so do not ask for a confirmation first. A denied card means no: do not call again unless the user asks.

## Manage tasks

- Find the task with `schedules_list`, then use its `taskId`. Only tasks of this project exist for you.
- Read a task with `schedule_read` before you change its prompt, and send the whole new prompt.
- `schedule_pause` with `paused: true` or `false`; `schedule_run` starts it now; `schedule_delete` removes it with its history. Prefer a pause when the user only wants it to stop.
- A task that continues an existing session: only its name and times can change here. The rest is for the user on the Scheduled page.
- A check command, the end time, the permission timeout and "Notify when a run ends" (on by default) are set by the user on the Scheduled page (**Advanced** for the check command and the timeout).
- A refusal (a session or a turn that a schedule started) is final: tell the user why.
