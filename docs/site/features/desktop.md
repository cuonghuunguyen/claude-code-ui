# Desktop app (experimental)

::: warning Experimental
The desktop app is new. The installers are **not signed** with a purchased certificate and have **not been tested by hand** on every system. Expect rough edges and report them. The npm package (`claude-code-ui`) stays the main way to run claude-ui.
:::

The desktop app is a window around the same web UI, built with [Electron](https://www.electronjs.org). It runs the daemon for you, so you need neither Node.js nor a terminal.

## Install

Download the installer for your system from the newest `desktop-v` release on the [releases page](https://github.com/cuonghuunguyen/claude-code-ui/releases):

| System | Installer |
| --- | --- |
| macOS (Apple silicon, Intel) | `.dmg` |
| Windows | `-setup.exe` |
| Linux | `.AppImage` or `.deb` |

The first start needs one extra step because the builds are unsigned:

- **macOS:** right-click (Control-click) the app, **Open**, **Open**. Or System Settings › Privacy & Security › **Open Anyway**. Once only. Drag the app to Applications first: started from the DMG or Downloads, macOS runs a read-only copy and the app asks you to move it.
- **Windows:** SmartScreen shows "Windows protected your PC": **More info** › **Run anyway**.
- **Linux:** AppImage: `chmod +x Claude-UI_*.AppImage`, then run it. `.deb`: `sudo apt install ./Claude-UI_*.deb`.

## How it works

- If a claude-ui daemon already runs on this computer, the app opens its UI in its own window. Otherwise the app starts its own daemon, with a bundled Node.js. The Claude Agent SDK and the `claude` CLI download on the first start (about 14 s on the first start in a test on macOS) and are verified; later starts take under a second.
- Closing the window hides the app to the tray. **Quit** (<kbd>Cmd</kbd>+<kbd>Q</kbd> or the tray menu) stops only a daemon the app started. That daemon also ends when the app crashes.
- Links to other sites open in your default browser. `claude-ui://` links open the app.
- The app updates itself: it checks 10 seconds after the start and from the tray item **Check for updates**, asks before it downloads, stops its daemon, installs and relaunches. The Linux `.deb` does not update itself; your package manager does.
- **From 1.11.1 or older:** those builds do not update to the current app. Uninstall the old app, then install the new one. Your settings, projects and sessions stay.

## Good to know

- The desktop app brings its own Chromium, so the UI is the same on every system.
- A finished turn is announced by the daemon's own notification fallback, not by a notification of the app itself.
