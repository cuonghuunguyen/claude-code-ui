# MCP, skills & plugins

Three dialogs manage Claude Code's MCP servers, skills and plugins, the same way the VS Code extension does. Changes are saved to Claude Code's own config files, so the `claude` CLI sees them too. Addons, which change claude-ui itself, have their own dialog: see [Addons](addons).

## How to open them

| Dialog | Type in the prompt box | Or in the [palette](palette) |
| --- | --- | --- |
| **MCP servers** | `/mcp` | MCP servers |
| **Slash commands** (skills) | `/skills` or `/help` | Slash commands |
| **Manage Plugins** | `/plugins`, `/plugin` or `/marketplace` | Manage plugins |

## MCP servers

- See each server and its status. Open one to see its tools.
- Turn a server on or off, reconnect it, sign in to it, or remove it.
- **Add MCP server:** give a name, pick the **Transport** (stdio, SSE or HTTP) and the **Scope**, then **Add server**.
- OpenCode sessions: the dialog also offers the **User** scope, the global OpenCode config. See [OpenCode engine](opencode).
- If a server needs a browser sign-in, finish it: the dialog updates by itself, also from another machine when claude-ui is open over HTTPS (for example Tailscale). When the dialog asks for the address instead, paste the one the browser ended on. **Paste the address instead** switches to that by hand.

## Slash commands

Lists every command and skill. Each skill has a **state**:

| State | Claude sees it | You can run it |
| --- | --- | --- |
| On | Name and description | Yes |
| Name only | Name only | Yes |
| User only | No | Yes |
| Off | No | No |

## Plugins

- **Plugins** tab: installed and available plugins. Install, turn on or off, **Update plugin**, **Uninstall**.
- **Marketplaces** tab: add or remove plugin catalogs, or refresh one.

## Claude Code settings and instruction files {#claude-settings}

`/config` opens **Settings > Engines** at the session's engine. For Claude, **Claude Code settings** holds: default model, output style, reply language, thinking, automatic compact, workflows (and their size guideline and keyword start), and the base of new worktrees. A setting the Claude CLI does not offer is not shown.

- They are saved in Claude Code's own settings, so the `claude` CLI in a terminal uses them too. **New sessions** use them.
- **Output style (this project)** is saved per project and shows only with a project open.
- When Claude Code refuses a value, its message shows under the field and the old value stays.

`/memory` lists the instruction files in effect for the folder (`CLAUDE.md`, `AGENTS.md`), on every engine. Click a file to open it.

- A file inside your allowed folders opens for editing.
- A file outside them (for example in your user folder) asks first and opens **read-only**. This works only in a browser on the daemon's computer.
- On a [Side](wsl-docker) the list shows, but its files cannot be opened.

## Codex sessions {#codex-sessions}

In a [Codex](codex) session (experimental), `/mcp`, `/skills` and `/plugins` open the same dialogs for Codex.

- **MCP servers:** add (stdio or HTTP), turn on or off, reconnect, sign in, remove. claude-ui writes only your user `config.toml`. A server of the project's `.codex/config.toml` is shown but cannot be changed here. Sign-in also works from a browser on another machine. There is no **Clear authentication**. Opening the dialog starts your MCP programs, as Codex does.
- **Skills:** on or off per skill. A skill goes into a prompt as `$name`.
- **Plugins:** installed plugins (switch, **Uninstall**), plugins to install, marketplaces from GitHub, Git or a folder. Nothing is installed or updated without a click. The online catalogue of an account is not listed. There is no update of one plugin: updating a Git marketplace updates its installed plugins. Codex also updates its Git marketplaces by itself when it starts.

## Scopes

Where a setting is saved:

| Scope | Applies to | Saved in |
| --- | --- | --- |
| **Local** | This project, only you | `~/.claude.json` |
| **User** | All your projects | Your user settings |
| **Project** | Everyone who uses the repo | `.mcp.json` / `.claude/settings.json` in the repo |
