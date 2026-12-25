# Electron replaces Tauri for the desktop app

The desktop app is an Electron app (`packages/desktop`), no longer a Tauri one. ADR 0019 (attach or start, own what it started) stays as it is.

## Why

- One Chromium on the three systems instead of WKWebView, WebView2 and WebKitGTK: the UI is checked once, and popups work the same everywhere.
- The shell is TypeScript and shares the daemon's own code (`configDir`, `daemon.json`, `pairingUrl`) instead of mirroring it in Rust.
- The packaged app is driven by Playwright, so CI installs, updates and quits the real app.

It does not fix the failed updates of the Tauri builds ("web app not built"): those came from our daemon runtime and update code, and are fixed there (below).

## Considered options

- **Keep Tauri and fix the update**: smaller (55 MB instead of 164 MB for the macOS DMG) and a ready updater, but three webviews and a Rust mirror of daemon code to maintain.
- **electron-updater**: on macOS it needs an app signed with an Apple certificate, which this project does not have.
- **Electron with an own updater** (chosen): one code path on the three systems, checked with the updater key the project already has.

## Consequences

- The runtime folder of the daemon holds real copies of the web app, plugins and docs. Links into the app folder broke when an update replaced that folder while a daemon ran.
- The daemon ends with the app however the app ends: `desktop-boot.js` watches its stdin, whose other end the app holds. A daemon left by a crash would be attached to by the next, newer app.
- An update is installed only when the daemon has ended; on Windows also only when no process runs the bundled Node.js, because Windows does not replace a running program.
- The bundled Node.js stays: the daemon does not run in Electron's Node.js (`runAsNode` is off), so its behaviour is that of the npm package.
- Electron must be updated for security fixes; the web app gets no Node.js and no IPC, only the version marker.
- Installed Tauri builds read another manifest (`desktop-latest`) and are not offered the Electron build: their users install it once by hand.
