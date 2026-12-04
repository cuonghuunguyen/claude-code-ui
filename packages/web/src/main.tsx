import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { takeFirstUseSnapshot } from "./guide.ts";
import "./index.css";
import { applyColorTheme, applyTheme, loadColorTheme, loadPref } from "./theme.ts";
import { reloadOnStalePage } from "./preload-reload.ts";
import { adoptToken } from "./pairing.ts";
import { startBrowserLogs } from "./browser-logs.ts";
import { stallLog } from "./stall-log.ts";
import { consumeLaunches } from "./launch-queue.ts";
import { startFrameCap } from "./frame-cap.ts";

// First thing, before the theme or the app write any claude-ui.* key: the guided tour starts only in a browser that has none (docs/spec.md "First-use guide").
takeFirstUseSnapshot();

// Keep console errors, window errors and rejections of this browser for the bug report export (docs/spec.md "Browser logs"). Before the service worker registration so its failure is kept.
startBrowserLogs();
// After the console capture: its busy-page lines (docs/spec.md "Browser logs") reach the export and, with a reconnect, the daemon log.
stallLog.start();

// Spinners and theme effects at 25 frames a second, not 60: each frame repaints the page (frame-cap.ts).
startFrameCap();

// Before the first render, so a dark theme does not flash light. App's effect owns the "system" listener; stop this one.
applyColorTheme(loadColorTheme());
applyTheme(loadPref())();

// Pasting the pairing URL into an already open tab only changes the fragment; reload to reconnect with the token.
addEventListener("hashchange", () => location.hash.includes("token=") && location.reload());

// An installed app window that `claude-ui open` focuses gets the launch URL here (manifest launch_handler); its fragment goes through the hashchange handlers.
consumeLaunches();

reloadOnStalePage();

// Web Push needs a service worker; secure contexts only (https or localhost).
void navigator.serviceWorker?.register("/sw.js").catch((e) => console.error("service worker:", e));

// A `#token=` fragment is adopted before the first connect (it may need one GET /auth); without a fragment this resolves at once.
void adoptToken().finally(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
