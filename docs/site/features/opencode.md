# OpenCode engine

A session can run on [OpenCode](https://opencode.ai) instead of Claude. The prompt box, timeline, permissions, Rewind and the rest of the app work the same way. A third engine is [Codex](codex) (experimental).

![The new-session tab with the OpenCode engine and its model picker open](/screenshots/opencode.png)

## How to use

1. Install OpenCode (version 1.18.0 or newer; OpenCode 1 and OpenCode 2 both work, claude-ui picks the adapter by the binary's version) so that `opencode` is on the PATH of the daemon's computer. Otherwise set the path in [Settings › Engines › OpenCode](../reference/settings#opencode).
2. In the new-session tab, pick **OpenCode** in the **Engine** chip, the first chip of the row. The engine cannot change afterwards. Sidebar rows and the session header show an OpenCode tag.
3. Connect a provider: Settings › Engines › OpenCode › **Providers** › **Connect**, then an API key, or the login page of the provider in your browser. OpenCode's free models work without a provider.
4. Pick a model in the model picker. It lists every model OpenCode can run, grouped by provider. From 8 models it has a search field (name, id, provider). If the list fails, the footer says so and offers **Retry**. **Connect a provider…** in the footer opens Settings.
5. Pick an **agent** (Build, Plan or a custom agent of your OpenCode config) in the chooser next to the permission chooser. <kbd>Shift</kbd>+<kbd>Tab</kbd> cycles the agents.
6. Pick a permission mode. **Use OpenCode config** is the default: the OpenCode defaults, the `permission` section of `opencode.json` and the agent decide, and claude-ui adds no rules. **Ask before edits**, **Edit automatically** and, when enabled, **Bypass** add claude-ui's rules on top. A custom agent's own denials always win.

## Good to know

- Works as for Claude: prompts, steering a running turn, questions, permission requests, [Rewind](timeline#rewind), [Aside](aside), slash commands (`/compact`, `/undo`, `/redo`, `/clear` and the commands of your OpenCode config), [inline visualizations](visualize) and [orchestration](orchestration). A coordinator and each of its workers pick their own engine.
- Not available: the plan usage ring and the account switcher (they belong to Claude), Reload plugins. A control that an OpenCode session cannot use is hidden or disabled with the tooltip "Not supported by this session's engine".
- Rewind restores the files and the conversation together; OpenCode has no variant for only one of them. A file change by OpenCode shows in [Local history](timeline#local-history-file-timeline) with the content before the edit.
- The MCP servers, Skills and Plugins dialogs edit the `opencode.json` of the project, and Shells lists the background commands. The MCP dialog also has the **User** scope (`~/.config/opencode/opencode.json`): add and remove servers there; the Plugins dialog uninstalls a plugin of the user config, after a confirm. After such a change OpenCode 1 restarts its server when no turn, provider sign-in or session create runs. An OpenCode agent can start a [Fork](fork-subagents) and an [inline task](inline-tasks).
- `/clear`, `/new` and `/reset` start a new OpenCode session in the same tab with the model, agent, permission mode and effort of the old one. The old session stays in the list. It is refused while a turn runs.
- An OpenCode agent can run a subagent in the background: its card keeps running after the agent's turn ended, the session shows as running until the subagent ends, and its result starts a new turn. A permission ask of a background subagent names it and alerts you like any ask. Stop on a running turn also stops its background subagents; with only a subagent running, use Stop agent on its card. OpenCode 1 allows this through an experimental OpenCode option that claude-ui turns on; set the environment variable `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS=false` for the claude-ui daemon to turn it off.
- A subagent card shows the steps of the subagent (OpenCode 2) and its permission asks; **Stop agent** interrupts it. Its background commands show in Shells (OpenCode 2). Steps of an inline task stay after a reload.
- With OpenCode 2, the todo list shows in the todo dock. A question form from OpenCode 2 has typed fields (date, date and time, email, URL, number, range) and **Submit** stays blocked until the values are valid.
- Type `@` in the prompt box to list the subagents (for example `explore`) above the files. A mentioned subagent gets the task; the agent of the session does not change.
- While OpenCode retries a busy or rate-limited model, the end of the turn shows the reason and "Retrying in 12s · attempt 2" in place of Thinking. When OpenCode 1 gives a link with the reason, the line shows it.
- After a provider usage or rate limit stop, the session continues when the limit resets, at most 3 tries. A message of yours resets the count.
- A turn that OpenCode ends on its own shows a warning with the reason.
- OpenCode keeps the history and the provider logins of its sessions; claude-ui keeps neither. The daemon starts one `opencode serve` on the first OpenCode session. It listens on `127.0.0.1` only, behind a random password.
- A [side](wsl-docker) runs its own OpenCode (its PATH, or its own path setting). Settings › Engines › OpenCode edits the local daemon only.
- Settings › Engines › OpenCode › **Restart OpenCode** is refused while an OpenCode session runs.
- OpenCode 2: the model picker also lists the models of providers that a project defines in its `opencode.json`.
- The [commands the app runs itself](prompt-box#app-commands) use OpenCode's names: `/models`, `/variants`, `/themes`, also `/rename`, `/timeline`, `/thinking`, `/timestamps`, `/diff`, `/copy`, `/export`, `/status`, `/fork` (at a message), `/config` and `/memory`. Only OpenCode has `/agents`, `/sessions`, `/connect`, `/open`, `/terminal`, `/share` and `/unshare` (OpenCode 1). `/help`, `/mcps` and `/summarize` work too. A command that is not available is greyed out with the reason. A custom command with one of these names is shadowed.
- A [Fork](fork-subagents) or subagent run by OpenCode streams its reply inside its own card, not below it.
