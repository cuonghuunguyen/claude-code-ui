# Claude UI desktop app

A [Tauri 2](https://tauri.app) window on the web app of the Claude UI daemon of this machine, with a tray icon, a macOS menu, a single instance, `claude-ui://` links and the tab keys a browser keeps for itself (Cmd/Ctrl+W, T, 1..9, Ctrl+Tab).
Behaviour: `docs/spec.md` › Desktop app.

This version attaches only: start the daemon (`claude-ui`) and the window connects by itself (it polls `daemon.json` in the config directory every 2 s). It does not start a daemon.

## Build and run

Needs Rust 1.100.1 (`src-tauri/rust-toolchain.toml` pins it; install with [rustup](https://rustup.rs)) and `npm ci` at the repository root.

- macOS: Xcode command line tools. `npm run tauri -w @claude-ui/desktop -- build --bundles app` builds `Claude UI.app` under `src-tauri/target/release/bundle/macos/` (add `--debug` for a debug build, `--bundles dmg` for a DMG).
- Windows: [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (included in Windows 11) and the MSVC build tools.
- Linux: WebKitGTK 4.1 and the [Tauri prerequisites](https://tauri.app/start/prerequisites/#linux) (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libssl-dev`, `build-essential`).
- `npm run dev -w @claude-ui/desktop` runs the app from source; `npm test -w @claude-ui/desktop` runs the Rust unit tests.

To try it without touching your own install, start a daemon and the app with the same scratch config directory: `XDG_CONFIG_HOME=<dir> PORT=<port> npm start`, then `XDG_CONFIG_HOME=<dir> <path to the app binary>`.

## Layout

- `ui/index.html`: the loader page shown until a daemon is found.
- `src-tauri/src/config_dir.rs`, `daemon.rs`: where the daemon is (mirror of `configDir()` and `daemon.json`).
- `windows.rs`: main window, popups, link policy. `deep_link.rs`, `menu.rs`, `tray.rs`, `lib.rs`: the rest.
- `src-tauri/capabilities/default.json`: IPC for the loader page only; the web app of the daemon gets none.
