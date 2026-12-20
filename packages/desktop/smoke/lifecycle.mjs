// The app's daemon lifecycle (ADR 0019), checked with the real app binary, no WebDriver: Quit ends only the daemon the app started.
// Quit is the same code path as the tray menu's Quit, triggered by a file the smoke build watches (src-tauri/src/smoke.rs).
//   attach-quit : the app attaches to the test daemon; after Quit the test daemon still runs.
//   owned-quit  : no daemon runs; the app starts the bundled one (first start: downloads the Agent SDK and Claude Code from the npm registry);
//                 after Quit the daemon and every process started from its runtime are gone (Windows: the CLI holder cleanup of the ADR).
//   moved-app   : the app folder is copied elsewhere and started again: the runtime of the first start is reused (no download) and its
//                 data links (junctions on Windows) point into the copy again.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { alive, appBinary, daemonFile, otherApps, processList, reachable, sleep, startApp, testEnv, until, win } from "./lib.mjs";

const APP_WAIT = 20 * 60_000; // a first start downloads ~200 MB
const marks = (app) => app.log();

/** The cache root of the daemon: `$XDG_CACHE_HOME/claude-ui`; Windows `%LOCALAPPDATA%\claude-ui\cache` (the runner's own, the app is not given another). */
const cacheRoot = (env) => (win ? join(process.env.LOCALAPPDATA, "claude-ui", "cache") : join(env.XDG_CACHE_HOME, "claude-ui"));
const readyRuntimes = (cache) => {
  const root = join(cache, "desktop");
  return existsSync(root) ? readdirSync(root).filter((d) => existsSync(join(root, d, "ready"))).map((d) => join(root, d)) : [];
};

/** After a failed step: the app is killed (SIGTERM does not stop its daemon), so the daemon of its scratch config dir is stopped by the pid in that dir's daemon.json. */
function killRun(app, configHome, keep = []) {
  app.kill();
  const d = daemonFile(configHome);
  if (d && !keep.includes(d.pid) && alive(d.pid)) {
    try {
      process.kill(d.pid);
    } catch {}
  }
}

async function quitAndWait(app, what) {
  app.quit();
  await until(`${what}: the app exits after Quit`, () => app.exited(), 60_000);
}

async function attachQuit({ dir, daemon, step }) {
  const env = { ...process.env, ...(win ? {} : { SHELL: "/bin/sh" }), XDG_CONFIG_HOME: daemon.env.XDG_CONFIG_HOME };
  const app = startApp(env, dir, "attach");
  try {
    await until("attach-quit: the app attached and opened the UI", () => marks(app).includes("navigated the main window"), 60_000);
    step("the app attaches to the daemon that runs");
    await quitAndWait(app, "attach-quit");
    await sleep(1_000);
    if (!alive(daemon.pid) || !(await reachable(daemon.port))) throw new Error("attach-quit: Quit stopped a daemon the app did not start");
    step("Quit leaves a daemon the app did not start running");
  } finally {
    app.kill(); // attached to the test daemon: that one is the harness's, stopped by run.mjs
  }
}

/** Starts the app with no daemon running: its own is started and owned. Returns what the run needs to check the end. */
async function ownedStart({ dir, tag, bin, wait = APP_WAIT }) {
  const env = { ...testEnv(join(dir, tag)), ...(win ? {} : { SHELL: "/bin/sh", XDG_CACHE_HOME: join(dir, "cache") }) };
  const app = startApp(env, dir, tag, bin);
  const file = () => daemonFile(env.XDG_CONFIG_HOME);
  try {
    await until(`${tag}: the app started its own daemon`, async () => {
      if (app.exited()) throw new Error(`${tag}: the app exited (${app.exitCode()}) before its daemon was up`);
      // The daemon of a first start runs for minutes (download), it does not end: do not wait out the time limit for one that did.
      if (/the daemon ended/.test(app.log())) throw new Error(`${tag}: the app's daemon ended before it was up`);
      const d = file();
      return d && alive(d.pid) && (await reachable(d.port)) ? d : undefined;
    }, wait, 500);
    await until(`${tag}: the window navigated`, () => marks(app).includes("navigated the main window"), 30_000);
  } catch (e) {
    // Never leave the app running, and say what it said.
    killRun(app, env.XDG_CONFIG_HOME);
    let daemonLog = "";
    try {
      daemonLog = readFileSync(join(env.XDG_CONFIG_HOME, "claude-ui", "desktop-daemon.log"), "utf8").slice(-4000);
    } catch {}
    throw new Error(`${e.message}\n--- app output (tail) ---\n${app.log().slice(-3000)}\n--- desktop-daemon.log (tail) ---\n${daemonLog}`);
  }
  return { app, env, daemon: file(), config: env.XDG_CONFIG_HOME };
}

async function ownedQuit({ dir, step }) {
  const run = await ownedStart({ dir, tag: "owned" });
  const { app, env, daemon } = run;
  try {
    const cache = cacheRoot(env);
    const runtimes = readyRuntimes(cache);
    if (runtimes.length !== 1) throw new Error(`owned-quit: expected one ready runtime in ${cache}, found ${runtimes.length}`);
    step("the app starts its own daemon (first start: runtime downloaded)");
    const marker = join(cache, "desktop");
    await quitAndWait(app, "owned-quit");
    await until("owned-quit: the app's daemon ended", () => !alive(daemon.pid), 30_000);
    if (!win && daemonFile(env.XDG_CONFIG_HOME)) throw new Error("owned-quit: daemon.json is still there after Quit");
    // The Claude Code process of a session ends when its stdin closes with the daemon: give it a moment.
    const leftNow = () => processList().filter((p) => p.pid !== process.pid && p.cmd.includes(marker));
    await until("owned-quit: the runtime's processes end", () => leftNow().length === 0, 10_000, 500).catch(() => undefined);
    const left = leftNow();
    if (left.length) throw new Error(`owned-quit: processes of the app's runtime outlive Quit: ${JSON.stringify(left)}`);
    step("Quit stops the daemon the app started and leaves no process of its runtime");
    return { runtime: runtimes[0], cache };
  } finally {
    killRun(app, env.XDG_CONFIG_HOME);
  }
}

async function movedApp({ dir, runtime, step }) {
  // The app as a user moves it (DMG to Applications, an unzipped folder): the binary, its resources and the sidecar Node.js.
  const from = dirname(appBinary());
  // Laid out like a cargo output folder (target/debug with a .cargo-lock): that is where Tauri looks for the resources of a build that has no bundle.
  const to = join(dir, "moved-app", "target", "debug");
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, ".cargo-lock"), "");
  const node = win ? "node.exe" : "node";
  cpSync(appBinary(), join(to, basename(appBinary())));
  cpSync(join(from, node), join(to, node));
  cpSync(join(from, "app"), join(to, "app"), { recursive: true });
  const run = await ownedStart({ dir, tag: "moved-run", bin: join(to, basename(appBinary())), wait: 120_000 });
  const { app, env, daemon } = run;
  try {
    if (/phase=download/.test(app.log())) throw new Error("moved-app: the second start downloaded the runtime again");
    const link = readlinkSync(join(runtime, "app", "dist", "web")).replace(/^\\\\\?\\/, "");
    const norm = (p) => (win ? p.toLowerCase() : p);
    if (!norm(link).startsWith(norm(to))) throw new Error(`moved-app: the runtime's web link still points at ${link}, not into ${to}`);
    if (!(await reachable(daemon.port))) throw new Error("moved-app: the daemon does not serve the web app through the relinked folder");
    step("a moved app reuses its runtime and relinks it");
    await quitAndWait(app, "moved-app");
    await until("moved-app: the app's daemon ended", () => !alive(daemon.pid), 30_000);
  } finally {
    killRun(app, env.XDG_CONFIG_HOME);
  }
}

/** Runs the lifecycle checks; `step(name)` records a passed one. Throws at the first failure. */
export async function lifecycle({ dir, daemon, step }) {
  // The app of the WebdriverIO run ends with its session; a slow system (Windows) is given time, then the single-instance rule would forward the launch.
  await until("the app of the WebdriverIO run has ended", () => otherApps().length === 0, 30_000, 500).catch(() => undefined);
  const others = otherApps();
  if (others.length) throw new Error(`another Claude UI app is running (${others.map((p) => p.pid)}): the single-instance rule would forward this launch to it`);
  await attachQuit({ dir, daemon, step });
  const { runtime } = await ownedQuit({ dir, step });
  await movedApp({ dir, runtime, step });
}
