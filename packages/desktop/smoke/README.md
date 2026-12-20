# Desktop app smoke test

The E2E of journey 13 (`docs/testing.md`): the real desktop app against a test daemon, on Linux, macOS and Windows. CI: `.github/workflows/desktop.yml`.

Not an npm workspace: its dependencies (WebdriverIO, the Tauri service) have their own `package.json` and lockfile and never enter the root `npm ci`.

## What it checks

`test/smoke.e2e.ts` (WebdriverIO, one app instance attached to a test daemon from source; no Claude login: the daemon runs the fake Claude CLI of `packages/e2e`):

| Step | Checks |
|---|---|
| window loads | the window shows the UI of the daemon (`http://127.0.0.1:<port>`) and the connection status is `connected` |
| marker | `window.__CLAUDE_UI_DESKTOP__` has the app version and platform |
| project, session | the `claude-ui open` link opens a project; a prompt starts a session (a screenshot is kept) |
| Cmd/Ctrl+T, W, K | the keys reach the web app: new session tab, close tab (the window stays), command palette |
| external link | a script-clicked link to another site does not navigate the app window (`_self`) and opens no window. On macOS the `_blank` case is blocked by the webview before the app's link policy runs, so it proves little there; the policy itself is unit-tested (`windows.rs`) |
| popup | a `target=_blank` link to a page of the daemon opens a popup window of the app (Windows, Linux) |
| close, deep link | the close button hides the window, the app keeps running; a second launch with `claude-ui://session/<id>` shows it again and opens the session (Windows, Linux) |

`lifecycle.mjs` (the app binary itself, no WebDriver; Quit is the tray menu's code path, triggered by a file the smoke build watches):

| Step | Checks |
|---|---|
| attach, Quit | the app attaches to a running daemon; after Quit that daemon still runs |
| own daemon, Quit | with no daemon the app starts the bundled one (first start downloads the Agent SDK and Claude Code from the npm registry, about 200 MB); after Quit the daemon is gone and no process of its runtime is left (on Windows this covers the CLI holder cleanup) |
| moved app | a copy of the app in another folder starts again without a download and its runtime links (junctions on Windows) point into the copy |

## What CI cannot cover

Owner or ui-tester checks on a real desktop:

- The native layer: the real OS shortcut (the keys here are sent into the page by the WebDriver server, so the menu and OS accelerators are not exercised), the tray icon and its menu, the Dock icon, window state across restarts, the native close button.
- That the default browser really opens an external link (the runner has one, the test only proves the app did not navigate; `mailto:` and `_blank` links are blocked by the webview itself on macOS when a script clicks them).
- A popup window on macOS: WKWebView opens a window only for a user gesture, which a script cannot make. The classification of links is unit-tested (`src-tauri/src/windows.rs`).
- A deep link on macOS: the OS delivers it to the installed bundle by an open-url event, not to a second launch of the binary. The link forms are unit-tested (`deep_link.rs`); the bundle is the owner's manual check.
- Whether the window is hidden: the close step uses the WebDriver close and only proves the page and the app stay alive afterwards; WebDriver cannot read the native visibility, and the native close button is a manual check.
- A Claude turn with a real login, OS notifications, drag and drop from the OS, IME, the signed and notarized bundle, the updater (`docs/desktop-release.md`: the release workflow builds the installers; the update from an older build is checked by hand with a local manifest).
- The WebView2 and WebKitGTK versions of a user's machine: the runner has one version each.

## Run it locally

```sh
export PATH=/opt/homebrew/opt/rustup/bin:$PATH             # macOS with Homebrew's rustup; the toolchain is pinned in src-tauri/rust-toolchain.toml
npm ci && npm ci --prefix packages/desktop/smoke
npm run build -w @claude-ui/web-svelte
npm run tauri -w @claude-ui/desktop -- build --debug --no-bundle --features webdriver
node packages/desktop/smoke/run.mjs [--only smoke|lifecycle]
```

Close Claude UI first: a second launch of the app only forwards to the running one (single instance); the script refuses to start then. It never touches a daemon it did not start (scratch config dir, free port, stopped by pid). Evidence (screenshots, logs) goes to `packages/desktop/smoke/evidence/` or `$SMOKE_EVIDENCE`. On macOS the first run of the lifecycle part needs the network (npm registry).

Linux needs a display and a session bus (`xvfb-run -a dbus-run-session -- node packages/desktop/smoke/run.mjs`); the libraries are listed in the workflow.

## Driver provider

All three systems use the embedded provider of `@wdio/tauri-service`: the Cargo feature `webdriver` compiles `tauri-plugin-wdio-webdriver` into the debug build, which starts a WebDriver server only when `TAURI_WEBDRIVER_PORT` is set (the service sets it). It drives WKWebView, WebView2 and WebKitGTK natively and needs no `tauri-driver`, `msedgedriver` or `WebKitWebDriver`. A release build never has the feature. If one system turns out broken, switch it to `driverProvider: "external"` in `wdio.conf.ts` (Linux: `webkit2gtk-driver`, Windows: msedgedriver; the service installs `tauri-driver`).

On macOS an element command (`$()`) takes about 12 s with the embedded driver, a script (`browser.execute`) milliseconds; the specs drive the page with scripts (`test/helpers.ts`).

## Reuse for another spec (the webview checklist)

`SMOKE_SPECS=test/webviews.e2e.ts node run.mjs --only smoke` runs another spec on the same harness (test daemon, app, scratch config, evidence folder). `test/helpers.ts` has the shared pieces: `MOD` key, page helpers (`count`, `click`, `waitShown`, `run`), `screenshot(name)` (saved as `<name>-<os>.png` in the evidence folder, uploaded by the workflow), `launchWith(link)`.
