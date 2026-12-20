// Runs the desktop smoke test the way CI does, and locally (README.md): a test daemon from source on a free port with a scratch config dir,
// the app (a debug build with the `webdriver` feature) attached to it through WebdriverIO, then the daemon lifecycle checks (lifecycle.mjs).
// Everything it starts is stopped by pid; the scratch folder is removed. Exit code 0 only when every step passed.
//   node run.mjs [--only smoke|lifecycle]
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appBinary, here, otherApps, scratch, startTestDaemon, win } from "./lib.mjs";
import { lifecycle } from "./lifecycle.mjs";

const webviews = (process.env.SMOKE_SPECS ?? "").includes("webviews");
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
const evidence = process.env.SMOKE_EVIDENCE || join(here, "evidence");
rmSync(evidence, { recursive: true, force: true });
mkdirSync(evidence, { recursive: true });
const results = [];
const step = (name) => (results.push({ name, ok: true }), console.log(`ok  ${name}`));

if (!existsSync(appBinary())) {
  console.error(`smoke: no app binary at ${appBinary()}\nBuild it: npm run tauri -w @claude-ui/desktop -- build --debug --no-bundle --features webdriver`);
  process.exit(2);
}
if (!existsSync(join(here, "..", "..", "web-svelte", "dist", "index.html"))) {
  console.error("smoke: the web app is not built (npm run build -w @claude-ui/web-svelte)");
  process.exit(2);
}
const others = otherApps();
if (others.length) {
  console.error(`smoke: another Claude UI app is running (pid ${others.map((p) => p.pid).join(", ")}): close it first, a second launch would only forward to it`);
  process.exit(2);
}

function seedWebviewProject(dir) {
  const write = (rel, text) => (mkdirSync(join(dir, rel, ".."), { recursive: true }), writeFileSync(join(dir, rel), text));
  const git = (...args) => execFileSync("git", ["-c", "user.name=smoke", "-c", "user.email=smoke@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "ignore" });
  write("src/a.ts", "export const a = 1;\nexport const b = 2;\n");
  write("src/edit.ts", "export const edit = 1;\n");
  write("long.txt", Array.from({ length: 600 }, (_, i) => `line ${i + 1}`).join("\n") + "\n");
  write("notes.md", ["# Notes", "", "Inline math $E = mc^2$ and a block:", "", "$$", "\\int_0^1 x^2 dx = \\frac{1}{3}", "$$", "", "```mermaid", "graph TD", "  A[Start] --> B[End]", "```", "", "```visualize", '<div style="padding:12px">visualize frame</div>', "```", ""].join("\n"));
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "seed");
  write("src/a.ts", "export const a = 1;\nexport const b = 3;\nexport const c = 4;\n"); // the change the Changes pane shows
}

const tmp = scratch("smoke");
const projects = join(tmp.dir, "projects");
const project = join(projects, "smoke-project");
mkdirSync(project, { recursive: true });
const projectReal = realpathSync(project);
writeFileSync(join(project, "README.md"), "smoke\n");
// The webview checklist (test/webviews.e2e.ts) needs a git project with a committed file that has a change, a Markdown file and a long file.
if (webviews) seedWebviewProject(projectReal);
let daemon;
let failed = false;
try {
  // The checklist's Markdown preview draws a `visualize` fence only when the setting is on (off by default).
  if (webviews) {
    mkdirSync(join(tmp.dir, "config", "claude-ui"), { recursive: true });
    writeFileSync(join(tmp.dir, "config", "claude-ui", "settings.json"), JSON.stringify({ chat: { visualize: true } }));
  }
  daemon = await startTestDaemon(tmp.dir, projects, [projectReal]);
  console.log(`smoke: test daemon on port ${daemon.port}, config ${daemon.env.XDG_CONFIG_HOME}`);
  if (only !== "lifecycle") {
    const env = { ...process.env, ...(win ? {} : { SHELL: "/bin/sh" }), XDG_CONFIG_HOME: daemon.env.XDG_CONFIG_HOME, SMOKE_PROJECT: projectReal, SMOKE_EVIDENCE: evidence };
    const wdio = join(here, "node_modules", "@wdio", "cli", "bin", "wdio.js");
    const code = await new Promise((res) => spawn(process.execPath, [wdio, "run", "wdio.conf.ts"], { cwd: here, env, stdio: "inherit" }).once("exit", (c) => res(c ?? 1)));
    if (code !== 0) throw new Error(`the WebdriverIO smoke spec failed (exit ${code})`);
    step("WebdriverIO smoke spec");
  }
  if (only !== "smoke") await lifecycle({ dir: tmp.dir, daemon, step });
} catch (e) {
  failed = true;
  console.error(`\nsmoke FAILED: ${e?.stack || e}`);
} finally {
  try {
    writeFileSync(join(evidence, "test-daemon.log"), daemon?.log() ?? "");
  } catch {}
  await daemon?.stop();
  if (process.env.SMOKE_KEEP) console.log(`smoke: scratch folder kept: ${tmp.dir}`);
  else tmp.cleanup();
}
console.log(`\nsmoke: ${results.length} passed${failed ? ", FAILED" : ""}`);
process.exit(failed ? 1 : 0);
