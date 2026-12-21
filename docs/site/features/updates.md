# Updates

claude-code-ui checks npm for a new version when it starts and once a day, and can update itself.

## How to update from the app

1. When a new version exists, a notice shows **Update available**.
2. Click **Update and restart**. It installs the new version while your sessions keep running.
3. It restarts once no session is working. A running Claude turn does not hold it back (see below). **Restart now** does not wait: it ends running turns that need the daemon and closes terminals.
4. The page reconnects by itself. Your sessions come back.

**Not yet** hides the notice until the next version.

## Check for updates yourself

Open **Settings › Help & diagnostics › About**. The **Updates** row shows the version you can install, even after **Not yet**. Click **Check for updates** to ask npm now, then **Update and restart**.

From the command palette, run **Check for updates**. A new version brings the notice back. Otherwise a message says you have the latest version.

## How to update from a terminal

```sh
claude-ui update
```

The next start runs the new version.

## Good to know

- A running Claude turn survives a restart of the daemon: after an update restart, a crash or a kill, the restarted daemon reattaches to the same Claude CLI, the turn goes on in the UI and a pending permission request is asked again. Quitting (<kbd>Ctrl</kbd>+<kbd>C</kbd>, closing the terminal) still ends the CLIs. The update still waits for OpenCode turns, Bash mode commands and terminal CLI turns.
- Updates go into the `versions/` folder of the [config folder](../reference/cli#files). No global install and no `sudo` needed. It also works when you run it with `npx`.
- `npm i -g claude-code-ui@latest` still works too.
- If a new version does not start, claude-code-ui starts the previous one and says so. To retry, delete `versions/<version>` in the config folder and restart.
- A source checkout (`npm start`) does not update itself.
- Turn the check off with `--no-update-check`. Use a registry mirror with `CLAUDE_UI_UPDATE_REGISTRY=https://npm.example.com`.
- The check only asks npm for the latest version number. Nothing about you or your sessions is sent.
- A Claude turn that a quit of claude-ui ended (SIGTERM) shows as **Interrupted** after the next start: a marker in the sidebar, a dock above the prompt box with **Resume** and **Dismiss**, and a notice listing every interrupted session. **Resume** sends `continue`. A turn that ended normally, or one still held after a crash, is not marked.
