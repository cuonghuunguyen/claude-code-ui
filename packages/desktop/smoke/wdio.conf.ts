// WebdriverIO config of the desktop smoke test (README.md). The Tauri service starts the app binary with its embedded WebDriver server
// (the Cargo feature `webdriver`, src-tauri/src/smoke.rs and tauri-plugin-wdio-webdriver); there is no external driver on any OS.
// run.mjs starts the test daemon and sets the environment; running this file alone needs the same variables (see run.mjs).
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const exe = process.platform === "win32" ? "claude-ui-desktop.exe" : "claude-ui-desktop";
/** The debug build with the `webdriver` feature (npm run tauri -w @claude-ui/desktop -- build --debug --no-bundle --features webdriver). */
export const appBinary = process.env.CLAUDE_UI_DESKTOP_BIN || resolve(here, "..", "src-tauri", "target", "debug", exe);
/** `SMOKE_SPECS`: comma-separated spec files (relative to this folder); default the smoke spec. Another suite (the webview checklist) reuses the harness this way. */
const specs = (process.env.SMOKE_SPECS || "test/smoke.e2e.ts").split(",").map((s) => resolve(here, s.trim()));

export const config: WebdriverIO.Config = {
  runner: "local",
  specs,
  maxInstances: 1,
  capabilities: [{ browserName: "tauri" }],
  services: [["@wdio/tauri-service", { appBinaryPath: appBinary, driverProvider: "embedded", captureBackendLogs: true, captureFrontendLogs: false }]],
  framework: "mocha",
  // One mocha test per step; the first failing step ends the run (later steps depend on the earlier ones) and names itself in the report.
  mochaOpts: { ui: "bdd", timeout: 180_000, bail: true },
  reporters: ["spec"],
  logLevel: "warn",
  outputDir: join(process.env.SMOKE_EVIDENCE || join(here, "evidence"), "wdio-logs"),
  waitforTimeout: 30_000,
  connectionRetryTimeout: 180_000,
};
