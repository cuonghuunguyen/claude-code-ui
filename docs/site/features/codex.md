# Codex engine (experimental)

A session can run on [OpenAI Codex](https://github.com/openai/codex) instead of Claude or [OpenCode](opencode). The engine is **experimental**, off by default, and **has never been tested with a real Codex account**: the tests use a mock model and a fake Codex.

Codex sends your prompts and code context to OpenAI, or to the model provider of your Codex configuration. claude-ui keeps no API key and no login: Codex stores them.

![The new-session tab with the Codex engine and its model picker open](/screenshots/codex.png)

## Turn it on {#turn-it-on}

1. Install Codex 0.179.0 or newer on the computer of the daemon: `npm install -g @openai/codex`.
2. Open **Settings › Engines › Codex (experimental)** and turn on **Use Codex**. No restart is needed.
3. Check the status in the same section. If `codex` is not on the PATH, set the path there.
4. [Sign in](#sign-in).
5. In the new-session tab, pick **Codex** in the **Engine** chip. The engine cannot change afterwards.

The environment variable `CLAUDE_UI_EXPERIMENTAL_CODEX=1` of the daemon also turns Codex on. The switch then shows on and cannot be moved.

Turning Codex off deletes nothing. Codex sessions leave the session list and come back when it is on again. An open tab stays readable and keeps the text in its prompt box. Queued messages wait. Turning it off is refused while a Codex session works or waits for your answer, while a plugin or marketplace is downloaded, and while a commit message is written.

## Sign in {#sign-in}

Press **Show account** in **Settings › Engines › Codex (experimental)**. There are three ways:

| Way | Use it when |
| --- | --- |
| **In this browser** | The browser is on the computer of the daemon and talks to it directly. |
| **With a code** | Any browser, for example your phone. It shows a page and a code. |
| **With an API key** | You pay for API use. The key goes to Codex once; claude-ui does not keep it. |

- The login is stored by Codex in its `CODEX_HOME` folder (`~/.codex` by default) on that computer. The Codex CLI with the same folder uses the same login.
- **Sign out** removes the login, also for that Codex CLI.
- A login made with the Codex CLI while Codex runs in claude-ui may show only after you turn Codex off and on.
- A provider of your Codex configuration that needs no login works without one.
- While signed out, a prompt is refused and its text stays in the prompt box.

## What works

- Prompts with images, streaming, thinking, commands, file changes, MCP calls and errors.
- Approval cards and questions, **Stop**, `!` commands, messages during a turn.
- Model and effort picker, context usage, the [plan usage](usage#codex-plan-usage) of a ChatGPT login.
- Permission modes, from **Ask before edits** to **Don't ask**. Bypass needs `--allow-bypass`.
- The sessions of your Codex CLI in your projects, listed after your first Codex session or when Codex is your default engine. Rename, archive, delete.
- [Rewind](timeline#rewind) of the conversation, fork (`/fork`, **Fork from message**), [Aside](aside) (`/btw`, starts in **Don't ask**, so it changes nothing).
- `/compact`, `/clear`, `/review` and `/goal` (below), and the [commands the app runs itself](prompt-box#app-commands).
- [MCP servers, skills and plugins](config-dialogs#codex-sessions).
- Subagents as cards, with **Stop agent**. A [fork run](fork-subagents) and an [inline task](inline-tasks), in the foreground or in the background.
- [Orchestration](orchestration#codex) (as coordinator and as worker), terminals of the project, [inline visualizations](visualize).
- The [Assistant](assistant#codex) can start and steer Codex sessions.

A background subagent that ends after the turn starts a new turn by itself, and its result appears without a prompt from you. No such turn starts after **Stop**, in Plan mode, or with the older multi-agent mode of Codex. With the older mode the model reads the result with your next prompt. After **Stop** and in Plan mode the result waits: the model reads it during your next prompt or only with the one after it. The model never reads it when Codex restarts or closes the idle session first. The card shows the result in all cases.

A background [inline task](inline-tasks#background-runs) starts a turn when it ends. A task that you stop starts none. A change to a stricter mode stops a background task that has `Bash`. A Codex session created before this update has no `inline_task_output` and `inline_task_stop`.

## `/review` and `/goal` {#review-goal}

- `/review` reviews your uncommitted changes. `/review <instructions>` reviews what you ask for. **Stop** ends it.
- `/goal <objective>` gives Codex a goal. It starts turns by itself until the goal is complete. `/goal` shows the goal; `/goal pause`, `/goal resume` and `/goal clear` control it.
- **Stop** ends the running turn; Codex starts no other until your next message.
- Switching to a stricter [permission mode](permissions) while a goal turn runs stops it and pauses the goal. Closing the session pauses it too.
- In **Plan** mode Codex works on no goal.
- Neither command appears as your message in the transcript. You see notices and Codex's work.

## What does not work {#limits}

| Not possible | Why |
| --- | --- |
| Restore files with Rewind | Codex cuts the conversation only. It also cuts whole turns, and the cut cannot be undone. |
| [Local history](timeline#local-history-file-timeline) of files that Codex changes | claude-ui gets no content from before the edit. |
| Quick compact | It would delete the history. Use `/compact`. |
| `/undo` and `/redo` | Codex cannot take back a cut. |
| Agent chooser | Codex has no primary agents. |
| Account switcher and provider list | Codex has one login per `CODEX_HOME`. |
| Share a session | Codex has no share link. |
| **Allow and retry** after a denial of Codex's reviewer | The reviewer can deny the call again. |
| "Always allow" on a card | Codex would keep the grant in stricter modes. |
| Continue by itself after a usage limit | Queued messages wait until you send one. |
| The Assistant running on Codex | It can only drive Codex sessions. |

## Know before you use it

- A command that matches an `allow` rule of your Codex rules (`CODEX_HOME/rules/*.rules`) runs without a question and without the sandbox, in every mode.
- Codex types into a terminal that it was allowed to start without asking again. The text shows in the transcript.
- A change to a stricter mode applies from the next prompt. Subagents that ran with wider rights are then deleted in Codex, with their history.
- A session that is open in another Codex (the CLI) refuses prompts, archive and delete.
- A session with a fork made from it cannot be deleted before the fork. Archive works.
- A session gets the tools of claude-ui when it is created. An older session does not get tools that you turn on later, or that an update adds (for example the scheduled task tools).

## Codex on a Side

A [side](wsl-docker) runs its own `codex` with its own login and its own sessions. claude-ui copies no login and no path to it.

- The switch of your computer also applies to the sides that claude-ui started. A side that you started yourself keeps its own switch.
- In **Settings › Engines › Codex (experimental)**, **Where** picks the computer whose status and account you see.
- On a side, sign in with a code or an API key only.
- A commit message of a project on a side is written by the Codex of that side, with its login ([Commit message engine](git#commit-message-engine)).
- The Codex model of [inline tasks](inline-tasks) applies on a side that knows this setting.
- Codex workers on a side are not possible yet.
