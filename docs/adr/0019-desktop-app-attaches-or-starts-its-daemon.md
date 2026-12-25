# The Desktop app attaches to a running Daemon or starts its bundled one, and stops only its own

One Hub runs per config directory. At start, and again when its Daemon is lost, the Desktop app first looks for a live Daemon of this config directory (a valid `daemon.json`, its pid alive, its port reachable, a token) and attaches to it, whoever started it. Only when there is none does it start the Daemon it bundles (Node.js and the daemon JS as a sidecar) and own it. Quit stops a Daemon the app started (SIGTERM, 10 s, then a kill) and leaves an attached one running. The app never stops, restarts or updates a Daemon it did not start.

The page comes from the Daemon, so the app and the Daemon versions need not match: any Daemon with a valid `daemon.json` is compatible.

## Considered options

- **Always start its own**: two Hubs on one config dir (two writers of the same state files and one `daemon.json`).
- **Adopt a CLI Daemon and keep it after Quit**: nobody can tell who owns the process, so Quit either kills a Daemon the user started in a terminal or leaves one the app started.
- **The app as a Side** (a second config dir): a second set of projects, settings and login, not the user's Hub.
- **Attach or start, own what it started** (chosen).

## Consequences

- `claude-ui` started in a terminal while the app's Daemon runs behaves as it does with any running Daemon (the port is in use, client commands talk to it). The app's Daemon is then the Hub, and Quit ends it; the terminal run that found it busy keeps nothing.
- The app passes only `--no-open`, so the saved Launcher options (port, roots) apply. If the saved port is in use by another program, the app starts again with `--port 0`.
- The Claude Agent SDK and Claude Code are not in the installer: the first start downloads them from the npm registry, checked against the registry's integrity, into a per-version runtime folder of the user's cache (`<cache>/desktop/<app version>-<SDK version>/app`, one runtime and the previous one are kept). Later starts need no network.
- The runtime folder is writable and holds copies of everything the Daemon reads, `cli.js` next to the `node_modules` of the SDK. Nothing in it points into the app folder, which an update or a move replaces.
- The Daemon of an app update runs from its own runtime folder, so a running Daemon is never edited. App updates are the app's job, not the Daemon's self-update (which is only on under the npm launcher).
- The Daemon also ends when the app crashes or is killed: `desktop-boot.js` watches its stdin, whose other end the app holds.
- Windows has no SIGTERM: the boot script answers the end of its stdin by closing the stdin of the Daemon, which closes its CLIs and ends. The boot script must outlive the Daemon: Windows kills the Daemon with it, and the CLIs and their holder would stay on the app's `node.exe`. The app waits for both (10 s, then a kill). An app that is itself killed ends the Daemon that hard way; the next Daemon takes over the CLIs.
- A signed macOS build must sign the sidecar Node binary and node-pty's native files with the hardened runtime and the entitlements Node needs (JIT, and no library validation for the node-pty module loaded from the cache); the downloaded `claude` binary is Anthropic's and outside the bundle.
