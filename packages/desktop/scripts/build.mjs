// Bundles the app's own code: dist/main.js (Electron main process) and dist/preload.cjs.
// CLAUDE_UI_UPDATE_KEY, CLAUDE_UI_UPDATE_URL: another updater key and manifest address, to test an update by hand (docs/desktop-release.md).
// CLAUDE_UI_DESKTOP_SMOKE=1: a test build, which installs an update without the question and quits when $CLAUDE_UI_SMOKE_QUIT_FILE exists. Never for a release.
import { build } from "esbuild";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const KEY = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEE5NzJFOEMyQzgwNkQ1RkMKUldUODFRYkl3dWh5cWNhcGdLSFp3WU5EcUdub1dnaU80OGtjc3AyV0g5bDV2RXdvMmVJTFRGV1EK";
// Not `desktop-latest`: the Tauri builds (up to 1.11.1) read that one and cannot install an Electron build.
const URL_ = "https://github.com/cuonghuunguyen/claude-code-ui/releases/download/desktop-electron-latest/latest.json";
rmSync(at("../dist"), { recursive: true, force: true });
const common = { bundle: true, platform: "node", target: "node24", external: ["electron"], logLevel: "warning" };
await build({
  ...common,
  entryPoints: [at("../src/main.ts")],
  outfile: at("../dist/main.js"),
  format: "esm",
  define: { UPDATE_KEY: JSON.stringify(process.env.CLAUDE_UI_UPDATE_KEY || KEY), UPDATE_URL: JSON.stringify(process.env.CLAUDE_UI_UPDATE_URL || URL_), SMOKE: String(process.env.CLAUDE_UI_DESKTOP_SMOKE === "1") },
});
await build({ ...common, entryPoints: [at("../src/preload.ts")], outfile: at("../dist/preload.cjs"), format: "cjs" });
