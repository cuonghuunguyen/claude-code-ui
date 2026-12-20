// Helpers of run.mjs and lifecycle.mjs: the test daemon, the app process, process listings. No dependencies.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const here = fileURLToPath(new URL(".", import.meta.url));
export const repo = resolve(here, "..", "..", "..");
export const win = process.platform === "win32";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const appBinary = () => process.env.CLAUDE_UI_DESKTOP_BIN || join(repo, "packages", "desktop", "src-tauri", "target", "debug", win ? "claude-ui-desktop.exe" : "claude-ui-desktop");

export async function until(what, check, timeoutMs = 30_000, stepMs = 200) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`${what}: not within ${timeoutMs} ms`);
    await sleep(stepMs);
  }
}

export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};
export const daemonFile = (configHome) => readJson(join(configHome, "claude-ui", "daemon.json"));
export const reachable = (port) =>
  fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.status === 200, () => false);

/** Command lines of all processes: `[{ pid, cmd }]`. */
export function processList() {
  if (win) {
    const out = execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"], { encoding: "utf8", maxBuffer: 64 << 20 });
    const rows = JSON.parse(out || "[]");
    return (Array.isArray(rows) ? rows : [rows]).map((r) => ({ pid: r.ProcessId, cmd: r.CommandLine ?? "" }));
  }
  return execFileSync("ps", ["-axo", "pid=,args="], { encoding: "utf8", maxBuffer: 64 << 20 })
    .split("\n")
    .map((l) => l.trim().match(/^(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), cmd: m[2] }));
}
/** Processes of another app instance already running (single instance: a second launch would only forward to it and exit). */
export const otherApps = () => processList().filter((p) => p.pid !== process.pid && /claude-ui-desktop(\.exe)?(\s|$|")/i.test(p.cmd));

/** A scratch folder (real path: Tauri finds the resources of a build without a bundle only when the app runs from a path with no symlink, /var on macOS); removed by `cleanup`. */
export function scratch(tag) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), `claude-ui-${tag}-`)));
  return { dir, cleanup: () => {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } catch (e) {
        console.error(`smoke: could not remove ${dir}: ${e.message}`);
      }
    },
  };
}

/** The environment of a test daemon and of an app that finds it: a scratch config dir, no Claude login, the fake Claude CLI of packages/e2e. */
export function testEnv(dir) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("CLAUDE_UI_") && k !== "CLAUDE_UI_DESKTOP_BIN") delete env[k];
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  mkdirSync(join(dir, "config"), { recursive: true });
  mkdirSync(join(dir, "claude"), { recursive: true });
  return { ...env, XDG_CONFIG_HOME: join(dir, "config"), CLAUDE_CONFIG_DIR: join(dir, "claude") };
}

/** The daemon from source on a free port (needs the web build and the root `npm ci`). Stopped by pid, never by name. */
export async function startTestDaemon(dir, root, projects = []) {
  const port = await freePort();
  const env = {
    ...testEnv(dir),
    CLAUDE_UI_E2E_CLAUDE_CLI: join(repo, "packages", "e2e", "support", "fake-claude-cli.mjs"),
    XDG_CACHE_HOME: join(dir, "cache"),
    ...(win ? { LOCALAPPDATA: join(dir, "localappdata") } : {}),
    PORT: String(port),
  };
  if (win) mkdirSync(env.LOCALAPPDATA, { recursive: true });
  // Added projects (daemon/src/projects.ts): the page opens a listed folder at once; an unlisted one asks "Add as a project?" first.
  mkdirSync(join(env.XDG_CONFIG_HOME, "claude-ui"), { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, "claude-ui", "projects.json"), JSON.stringify({ opened: Object.fromEntries(projects.map((p) => [p, Date.now()])), removed: {}, seeded: true }));
  const logFile = join(dir, "daemon.log");
  const out = [];
  const child = spawn(process.execPath, ["--import", "tsx", "packages/daemon/src/main.ts", "--port", String(port), "--roots", root, "--no-open", "--no-update-check", "--no-os-notify"], {
    cwd: repo,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", (d) => out.push(String(d)));
  child.stderr.on("data", (d) => out.push(String(d)));
  let exited;
  child.once("exit", (c) => (exited = c ?? -1));
  try {
    await until("the test daemon answers", async () => {
      if (exited !== undefined) throw new Error(`the test daemon exited (${exited}):\n${out.join("").slice(-2000)}`);
      return (await reachable(port)) && daemonFile(env.XDG_CONFIG_HOME)?.port === port;
    }, 120_000, 500);
  } catch (e) {
    child.kill();
    throw e;
  }
  return {
    port,
    pid: child.pid,
    env,
    log: () => out.join(""),
    logFile,
    stop: async () => {
      if (exited !== undefined) return;
      // The daemon ends on SIGTERM (and removes its daemon.json); on Windows `kill` ends the process.
      child.kill();
      await until("the test daemon ends", () => exited !== undefined, 20_000).catch(() => {
        if (exited === undefined) child.kill("SIGKILL");
      });
    },
  };
}

/** Starts the app binary itself (no WebDriver) with `env`; `quit` writes the file the smoke build watches (src-tauri/src/smoke.rs). */
export function startApp(env, dir, tag, bin = appBinary()) {
  const quitFile = join(dir, `${tag}.quit`);
  const out = [];
  const child = spawn(bin, [], { env: { ...env, CLAUDE_UI_SMOKE_QUIT_FILE: quitFile }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  child.stdout.on("data", (d) => out.push(String(d)));
  child.stderr.on("data", (d) => out.push(String(d)));
  let exitCode;
  child.once("exit", (c) => (exitCode = c ?? -1));
  return {
    pid: child.pid,
    log: () => out.join(""),
    exited: () => exitCode !== undefined,
    exitCode: () => exitCode,
    quit: () => writeFileSync(quitFile, ""),
    kill: () => {
      if (exitCode === undefined) child.kill();
    },
  };
}
