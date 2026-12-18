# Install & first run

claude-code-ui runs a small local server (the **daemon**) on your computer. You open its web page in a browser.

## What you need

- **Node.js 22** or newer.
- **Claude Code, logged in.** Run `claude login` once. claude-code-ui uses your Claude subscription. It does not use an API key.
- **Linux and WSL only:** a C++ toolchain, so the terminal panel can build. On Debian or Ubuntu: `sudo apt install build-essential python3`. Windows and macOS need nothing extra.

## How to start

1. Install it once and start it. The command is `claude-ui`:
   ```sh
   npm install -g claude-code-ui
   claude-ui
   ```
   Just trying it? `npx claude-code-ui` runs it without installing.
2. The terminal prints a **pairing link** (`http://127.0.0.1:4280/#token=…`) and a QR code.
3. Open the link in your browser. The token in the link pairs this browser with the daemon.
4. Click **Open project** and pick a folder. To start from nothing, use **New project…** or **Clone repository…** in the project chip of the New session tab (see [Projects](../features/projects#new-project-and-clone)).
5. Type a prompt and press <kbd>Enter</kbd>.

Then add the launcher: **Settings › Launcher › Launcher shortcut** (or run `claude-ui launcher install`) puts Claude UI in the Start menu (Windows), Applications (macOS) or the app menu (Linux). A click opens claude-ui in the browser when it runs, else starts it in a terminal window. See [Settings › Launcher](../reference/settings#launcher).

A short **guided tour** shows you around the first time. Skip it, or restart it later in **Settings › Help & diagnostics › Guide**.

## Good to know

- Keep the terminal open. Closing it stops the daemon. Your sessions stay saved and come back on the next start.
- Sessions keep running when you close the browser tab.
- By default the daemon only listens on `127.0.0.1` (this computer). To use it from your phone, see [Phone & remote access](../features/remote-access).
- Sessions can only use folders inside your home folder. Change that with [`--roots`](../reference/cli).
- Sessions you start in the `claude` CLI or the VS Code extension show up here too, and the other way round.
- Lost the pairing link? It is printed again at every start.
- Something broke? See [Troubleshooting](../reference/troubleshooting).
