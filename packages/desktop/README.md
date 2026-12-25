# Claude UI desktop app

An [Electron](https://www.electronjs.org) window on the web app of the Claude UI daemon of this machine, with a tray icon, a macOS menu, a single instance, `claude-ui://` links, self-update and the tab keys a browser keeps for itself (Cmd/Ctrl+W, T, 1..9, Ctrl+Tab).
Behaviour: `docs/spec.md` › Desktop app. Decisions: ADR 0019 (which daemon), ADR 0021 (Electron).

The app attaches to a running daemon (`daemon.json` of the config directory) or starts the one it bundles: Node.js, the daemon JS and node-pty. The Claude Agent SDK and Claude Code are not in the installer; the first start downloads them from the npm registry (checked against its integrity) into `~/.cache/claude-ui/desktop/`. Quit stops only a daemon the app started. Log: `<config dir>/desktop-daemon.log`.

## Build and run

Needs Node.js >= 22.18 and `npm ci` at the repository root. The build downloads Electron, Node.js and node-pty once.

- `npm run dev -w @claude-ui/desktop`: stage the daemon, bundle the app, run it from source.
- `npm run package -w @claude-ui/desktop`: the installers of this system in `out/<platform>-<arch>/` (`-- --dir`: only the unpacked app).
- Tests: `npx vitest run packages/desktop`.
- Smoke test: `node packages/desktop/smoke/build.mjs`, then `node packages/desktop/smoke/smoke.mjs`. It uses scratch folders and a free port. On Windows it installs the app for the user and uses the real config directory, so it runs only with `CI=1`.

To try the app without touching your own install: `XDG_CONFIG_HOME=<dir> <path to the app binary> --user-data-dir=<dir>`.

## Layout

- `src/main.ts`: start, menu, tray, Quit. `daemon.ts`: attach, start, watch, stop. `windows.ts`: windows, link policy, permissions. `links.ts`, `shell-env.ts`, `log.ts`: helpers.
- `src/updater.ts`, `update-feed.ts`, `minisign.ts`, `install.ts`: check, signature, replace the app.
- `src/preload.ts`: the version marker, the only thing the page gets from the app.
- `scripts/stage.mjs`: what the build bundles. `build.mjs`: the app's own code. `package.mjs`: electron-builder. `release-assets.mjs`: names, signs and lists the release files.
- The launcher of the bundled daemon is `packages/daemon/src/desktop-boot.ts`.
