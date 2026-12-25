// The marker the web app reads (packages/web/src/desktop.ts), on the daemon's pages only. The page gets no IPC.
import { contextBridge } from "electron";

const OS: Record<string, string> = { darwin: "macos", win32: "windows" };
const version = process.argv.find((a) => a.startsWith("--claude-ui-version="))?.split("=")[1] ?? "";
if (location.protocol === "http:" && location.hostname === "127.0.0.1") contextBridge.exposeInMainWorld("__CLAUDE_UI_DESKTOP__", { version, platform: OS[process.platform] ?? process.platform });
