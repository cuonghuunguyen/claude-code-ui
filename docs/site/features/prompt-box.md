# The prompt box

The box at the bottom of a session. You type prompts here, and pick the model, mode and effort.

## Keys

| Key | Does |
| --- | --- |
| <kbd>Enter</kbd> | Send |
| <kbd>Shift</kbd>+<kbd>Enter</kbd> | New line |
| <kbd>Enter</kbd> while Claude works | **Steer**: your message joins the running turn right away |
| <kbd>Alt</kbd>+<kbd>Enter</kbd> while Claude works (<kbd>Option</kbd>+<kbd>Enter</kbd> on a Mac) | **Queue**: your message waits and starts its own turn when Claude is idle |
| <kbd>Esc</kbd> | Stop the running turn (same as the **Stop** button) |
| <kbd>Shift</kbd>+<kbd>Tab</kbd> | Next [permission mode](permissions) |
| <kbd>Ctrl</kbd>+<kbd>L</kbd> | Jump to the prompt box from anywhere |

In **Settings > General > Sending** you can swap the two: <kbd>Enter</kbd> queues and <kbd>Alt</kbd>+<kbd>Enter</kbd> steers. The send button follows the same choice, and a hint above it shows the keys.

## Bash mode: `!`

1. Type `!` as the first character. The box turns into a shell prompt.
2. Type a command, for example `! npm test`, and press <kbd>Enter</kbd>.
3. It runs in the session's folder. The output shows in the timeline, and Claude sees it in the next turn.
4. **Stop** kills a command that hangs. To keep a long command running while you go on, click **Run in background** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>, see [Background shells](background-shells)).
5. <kbd>Esc</kbd> (or <kbd>Backspace</kbd> in an empty box) leaves bash mode.

While Claude works, a `!` command waits in the queue like a message and runs when the session is idle.

`!` also works in a new session's box: it starts the session and runs the command.

## Slash commands: `/`

- Type `/` to list commands and skills. Pick one with the arrows and <kbd>Enter</kbd>. <kbd>Tab</kbd> inserts it.
- A `/command` works in the middle of a message too, like in Claude Code.
- Some open a dialog instead of being sent: `/mcp`, `/skills` (or `/help`), `/plugins`, `/resume`. See [MCP, skills & plugins](config-dialogs).
- Many built-in commands open the app's own UI on every engine. See [Commands the app runs itself](#app-commands).
- `/clear` starts a fresh session in the same tab. In an OpenCode session `/new` and `/reset` do the same; the new session keeps the model, agent, permission mode and effort.
- `/btw <question>` asks an [aside](aside) in a floating popup, also while Claude works.
- `/tasks` (or `/bashes`) opens the [Background shells](background-shells) list.

## Commands the app runs itself {#app-commands}

These commands are not sent to the engine. The `/` list shows each one under the name of the session's engine; the names of the other engines work too (`/models` in Claude, `/model` in OpenCode).

| Command | Does |
| --- | --- |
| `/model`, `/effort`, `/permissions` (OpenCode: `/models`, `/variants`) | Opens the picker. With a value (`/effort high`) it applies it; a value that fits none or several opens the picker. |
| `/plan` | Switches to Plan mode. `/plan <text>` then sends the text. OpenCode plans with its Plan agent instead (`/agents`). |
| `/usage`, `/context` | Plan usage and context meter. In OpenCode `/usage` shows the context meter. |
| `/rename`, `/export`, `/copy`, `/diff`, `/status` | Renames (`/rename New title`), exports as Markdown, copies, shows the changes, shows the session's status. |
| `/rewind` | The [rewind](timeline#rewind) list. |
| `/fork` (also `/branch`) | A new session from a message. Claude forks the whole conversation. |
| `/config`, `/memory` | [Engine settings and instruction files](config-dialogs#claude-settings). |
| `/theme` (OpenCode: `/themes`), `/timeline`, `/thinking`, `/timestamps` | Appearance settings, the timeline, showing thinking and times. |

- A new session's box runs `/model`, `/effort`, `/permissions`, `/plan`, `/usage`, `/config`, `/memory`, `/theme` and `/sessions`. The others need a session.
- A command that cannot run now is greyed out; <kbd>Enter</kbd> shows the reason and keeps your text.
- A built-in that works only in a terminal or manages the login (for example `/vim`, `/logout`) is not sent. The reason shows and your text stays.
- A custom command or skill with the name of a command above (as the session's engine writes it) is **shadowed**: typed alone, the app's UI opens. For `/model`, `/effort`, `/permissions`, `/plan` and `/rename` this is also so with arguments. Rename your command to run it. Your command wins over another engine's name (an OpenCode command `/branch` runs; `/fork` still opens the app's UI). A custom command named like an unsupported built-in (your own `/vim`) still runs.

## Files and images

- Type `@` and part of a file name to mention a file. In an OpenCode session the list starts with the subagents (for example `explore`); a mentioned subagent gets the task ([OpenCode engine](opencode)).
- Paste or drop images into the box, or click **+** (**Add images and files**). PNG, JPEG, GIF and WebP go to Claude as images.
- Other files are uploaded and added to the prompt as a path.
- A file you copied in Explorer or Finder works too: paste it (<kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>⌘</kbd> <kbd>V</kbd> on a Mac) or drag it into the box. A folder is skipped with "Folders cannot be attached; mention them with @." and the other files still attach.
- A large text paste (more than 800 characters or more than 2 line breaks) shows as a block `[Pasted text #1 +120 lines]` in the box and in the sent message. Click the block to read the text. Delete it like one character (<kbd>Backspace</kbd>). Claude gets the whole text. Several pastes get numbers #1, #2…
- **Expand** (the unfold button on the pasted-text chip under the box, "Expand pasted text #1 into the prompt") replaces the block with its plain text, which you can edit. <kbd>Ctrl</kbd>+<kbd>Z</kbd> (**Undo**) brings the block and its chip back. If you copy the block's token and paste it again, the copy is inserted as plain text; the first one stays the block.

## Pickers under the box

Permission mode (see [Permissions & modes](permissions)), model, and thinking effort. On a phone they fold into one settings chip.

## Good to know

- The formatting row above the box writes plain Markdown. Its keys are on the [shortcuts page](../reference/shortcuts#in-the-prompt-box).
- What you type is saved as a draft in this browser. It survives a reload. Images are not saved in drafts.
- The ring next to the send button is the context meter. See [Usage & context](usage).
