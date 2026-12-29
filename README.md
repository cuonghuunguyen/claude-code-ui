# claude-code-ui

[![npm](https://img.shields.io/npm/v/claude-code-ui)](https://www.npmjs.com/package/claude-code-ui)
[![license](https://img.shields.io/npm/l/claude-code-ui)](https://github.com/cuonghuunguyen/claude-code-ui/blob/main/LICENSE)
[![docs](https://img.shields.io/badge/docs-claudecodeui.cuonghuunguyen.app-blue)](https://claudecodeui.cuonghuunguyen.app/)

A web UI for Claude Code. Run, watch and steer many sessions from your browser or phone. A small local daemon runs everything on your own machine: no cloud, no relay, no telemetry. Unofficial; not affiliated with Anthropic.

**Docs: https://claudecodeui.cuonghuunguyen.app/**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/cuonghuunguyen/claude-code-ui/main/docs/site/public/screenshots/workspace-dark.png">
  <img alt="claude-code-ui: projects and sessions on the left, a session in the middle, the changes panel on the right" src="https://raw.githubusercontent.com/cuonghuunguyen/claude-code-ui/main/docs/site/public/screenshots/workspace-light.png">
</picture>

## Install

You need Node.js 22+ and Claude Code logged in (`claude login`; your subscription is used, no API key). On Linux and WSL also a C++ toolchain for the terminal panel (`sudo apt install build-essential python3`).

```sh
npm install -g claude-code-ui
claude-ui
```

It prints a pairing link and a QR code. Open the link to use the app. Then add the launcher: **Settings › Launcher › Launcher shortcut** (or run `claude-ui launcher install`) puts Claude UI in the Start menu (Windows), Applications (macOS) or the app menu (Linux), so you can start it without a terminal.

Just trying it? `npx claude-code-ui` runs it without installing.

Let your AI assistant do it: paste this into Claude Code (or any agent with a shell):

```text
Install claude-code-ui by following https://claudecodeui.cuonghuunguyen.app/install.md
```

With the daemon running, other terminals can ask it: `claude-ui status`, `claude-ui sessions` (`--json` for scripts), `claude-ui projects`, `claude-ui workers`, and `claude-ui open` to open the app in the installed app or your browser (`--print` prints the pairing link). `claude-ui open <file|folder>` opens a file in the running app, or asks to add a folder as a project. After `claude-ui update`, run `npm i -g claude-code-ui` to get the new launcher with these commands. To use it from your phone, start it with `claude-ui --tailscale`.

## What you get

- Sessions in tabs, grouped by project. They keep running when the browser closes.
- Same behavior as Claude Code: permission prompts, modes, models, slash commands, skills, `/rewind`. Sessions from the `claude` CLI show up too.
- A Focus page and notifications for everything that waits for you.
- File tree and editor, diffs, a git graph and a terminal next to the chat.
- Works on a phone and installs as an app (over HTTPS).
- [Addons](https://claudecodeui.cuonghuunguyen.app/features/addons): themes, panes, a band, slash commands and drawings for code blocks, installed from git.
- [Inline visualizations](https://claudecodeui.cuonghuunguyen.app/features/visualize): Claude draws charts, diagrams and small widgets in its replies, in a sandboxed frame.
- Windows with WSL, and Docker containers, from one install.
- [Scheduled tasks](https://claudecodeui.cuonghuunguyen.app/features/scheduled-tasks) start a session at the times you set; the [Assistant](https://claudecodeui.cuonghuunguyen.app/features/assistant) operates the app for you.
- [Workspaces](https://claudecodeui.cuonghuunguyen.app/features/projects#workspaces) group projects; [popup windows](https://claudecodeui.cuonghuunguyen.app/features/panes#a-popup-window) put a session or a pane on another screen.
- [Discuss](https://claudecodeui.cuonghuunguyen.app/features/discussion) parts of a reply in side chats. Also runs OpenCode and, experimentally, Codex.

Read more:
[Install & first run](https://claudecodeui.cuonghuunguyen.app/guide/install) ·
[Quick tour](https://claudecodeui.cuonghuunguyen.app/guide/tour) ·
[Keyboard shortcuts](https://claudecodeui.cuonghuunguyen.app/reference/shortcuts) ·
[CLI flags](https://claudecodeui.cuonghuunguyen.app/reference/cli) ·
[Troubleshooting](https://claudecodeui.cuonghuunguyen.app/reference/troubleshooting) ·
[Privacy](https://claudecodeui.cuonghuunguyen.app/reference/privacy) ·
[FAQ](https://claudecodeui.cuonghuunguyen.app/guide/faq) ·
[How it compares](https://claudecodeui.cuonghuunguyen.app/guide/compare)

For AI assistants: [install.md](https://claudecodeui.cuonghuunguyen.app/install.md) (install steps for an agent), [llms.txt](https://claudecodeui.cuonghuunguyen.app/llms.txt) (index) and [llms-full.txt](https://claudecodeui.cuonghuunguyen.app/llms-full.txt) (all docs in one file).

## Desktop app (preview)

`packages/desktop` is an Electron window on the web app of the running daemon, with a tray icon and the tab keys a browser keeps for itself (Cmd/Ctrl+W, T, 1..9). It is built from source for now: see [packages/desktop/README.md](packages/desktop/README.md).

## FAQ

**Is this a GUI for Claude Code?** Yes: a free, open-source web UI. `npm install -g claude-code-ui`, run `claude-ui`, open the printed link, and use Claude Code in the browser.

**Can I use Claude Code from my phone?** Yes. `claude-ui --tailscale` prints an HTTPS link and QR code that only your devices can open; the app installs on the Home Screen and sends push notifications.

**Can I run many Claude Code sessions in parallel?** Yes. Sessions are tabs grouped by project, each can get its own git worktree, and the Focus page shows every session that waits for you.

**Does it need an API key?** No. It uses your Claude subscription (`claude login`).

**Is it the same as CloudCLI / "Claude Code UI" (claudecodeui)?** No, that is a separate project with a similar name. This one is `cuonghuunguyen/claude-code-ui`, npm package `claude-code-ui`, command `claude-ui`. See [How it compares](https://claudecodeui.cuonghuunguyen.app/guide/compare).

## Security in one paragraph

The daemon can run any command on your machine, so treat access to it like shell access. It listens on `127.0.0.1` only (unless `--lan`), every connection needs the pairing token, sessions stay inside `--roots`, and permission prompts are on by default. Keep the pairing link private. Details: [Privacy](https://claudecodeui.cuonghuunguyen.app/reference/privacy).

## Contributing

Build from source, project layout, tests and release steps: [CONTRIBUTING.md](https://github.com/cuonghuunguyen/claude-code-ui/blob/main/CONTRIBUTING.md). Changes: [CHANGELOG.md](https://github.com/cuonghuunguyen/claude-code-ui/blob/main/CHANGELOG.md).

## License

[MIT](https://github.com/cuonghuunguyen/claude-code-ui/blob/main/LICENSE). Bundled third-party licenses: [THIRD_PARTY_NOTICES.md](https://github.com/cuonghuunguyen/claude-code-ui/blob/main/THIRD_PARTY_NOTICES.md).
