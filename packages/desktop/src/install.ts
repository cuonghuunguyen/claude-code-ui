// Replaces the installed app with a verified update. The daemon the app started is already gone when these run.
import { execFile, spawn } from "node:child_process";
import { accessSync, closeSync, chmodSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const detached = (file: string, args: string[]) => spawn(file, args, { detached: true, stdio: "ignore" }).unref();
const STAGE = ".claude-ui-update-";
const SETUP = "claude-ui-update-";

/** Whether this user may replace the app: checked before the download, not when the daemon is stopped already. */
export function replaceable(path: string) {
  try {
    for (const p of [dirname(path), path]) accessSync(p, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** macOS: unpacks next to the app (same volume, so the swap is two renames), checks the new app, then swaps. A failed swap puts the old app back. */
export async function swapApp(bundle: string, archive: Buffer, version: string) {
  const stage = mkdtempSync(join(dirname(bundle), STAGE));
  let keep = false;
  try {
    const file = join(stage, "app.tar.gz");
    writeFileSync(file, archive);
    const out = join(stage, "new");
    mkdirSync(out);
    await run("/usr/bin/tar", ["-xzf", file, "-C", out]);
    const name = readdirSync(out).find((n) => n.endsWith(".app"));
    if (!name) throw new Error("the update holds no app");
    const next = join(out, name);
    const plist = async (app: string, key: string) => (await run("/usr/bin/plutil", ["-extract", key, "raw", join(app, "Contents", "Info.plist")])).stdout.trim();
    if ((await plist(next, "CFBundleIdentifier")) !== (await plist(bundle, "CFBundleIdentifier"))) throw new Error("the update is another app");
    if ((await plist(next, "CFBundleShortVersionString")) !== version) throw new Error("the update has another version");
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", next]);
    const old = join(stage, "old.app");
    renameSync(bundle, old);
    try {
      renameSync(next, bundle);
    } catch (e) {
      try {
        renameSync(old, bundle);
      } catch {
        // The only copy of the app.
        keep = true;
        throw new Error(`the app is now at ${old}: move it back to ${bundle}`);
      }
      throw e;
    }
  } finally {
    // The running process has its files open: removing the old app is safe.
    if (!keep) rmSync(stage, { recursive: true, force: true });
  }
}

/** Starts the app again when this process is gone. */
export function relaunchApp(bundle: string) {
  detached("/bin/sh", ["-c", 'while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; exec /usr/bin/open -n "$2"', "sh", String(process.pid), bundle]);
}

/** Linux: replaces the AppImage file; the running one keeps its open file. */
export function swapAppImage(path: string, data: Buffer) {
  const next = join(dirname(path), `${STAGE}${basename(path)}`);
  try {
    writeFileSync(next, data);
    chmodSync(next, 0o755);
    renameSync(next, path);
  } finally {
    rmSync(next, { force: true });
  }
}
/** Not `app.relaunch`: it starts the program in the AppImage's mount, which goes with this process. */
export function relaunchAppImage(path: string) {
  detached("/bin/sh", ["-c", 'while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; exec "$2"', "sh", String(process.pid), path]);
}

/** Windows refuses to write a program file that still runs: waits until no process runs the bundled Node.js. */
export async function released(file: string, ms: number) {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    if (!existsSync(file)) return true;
    try {
      closeSync(openSync(file, "r+"));
      return true;
    } catch {
      if (Date.now() > end) return false;
    }
  }
}

/** Windows: the NSIS installer replaces the app when this process has ended and starts it again. Rejects when it does not start (a virus scanner took the file). */
export async function runInstaller(data: Buffer, version: string) {
  const file = join(mkdtempSync(join(tmpdir(), SETUP)), `Claude-UI-${version}-setup.exe`);
  writeFileSync(file, data);
  const child = spawn(file, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore" });
  await new Promise((resolve, reject) => child.once("spawn", resolve).once("error", reject));
  child.unref();
}
/** Removes the setup programs of earlier updates. */
export function removeInstallers() {
  for (const name of readdirSync(tmpdir()).filter((n) => n.startsWith(SETUP))) {
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true });
    } catch {
      // Still running: the next check removes it.
    }
  }
}
