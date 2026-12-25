// The desktop app's daemon launcher (docs/spec.md "Desktop app", ADR 0019). The app ships Node.js, this build's daemon JS and node-pty;
// the Agent SDK and the Claude Code binary are NOT in the installer: on the first start this script fetches them from the npm registry
// (checked against the registry's integrity, like the Sides' bundle) into a per-version runtime folder of the user's cache, then runs the
// daemon from there. Run by the bundled Node: `node <resources>/app/dist/desktop-boot.js [daemon args]`.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { claudePackage, ensureParts, sideCacheDir, type BundleTarget, type Part } from "./side-bundle.ts";

/** The platforms the app is built for. `win32-x64` has Node.js in the app too, so it needs no Node part. */
export type DesktopTarget = BundleTarget | "win32-x64";

/** The npm platform package of the target's Claude Code binary (`claude-agent-sdk-<target>`). */
const packageOf = (target: DesktopTarget) => claudePackage(target as BundleTarget);

/** The target of this machine, or an error sentence (the loader shows it). */
export function desktopTarget(platform: string, arch: string): DesktopTarget {
  const t = `${platform}-${arch}`;
  if (t === "darwin-arm64" || t === "darwin-x64" || t === "linux-x64" || t === "linux-arm64" || t === "win32-x64") return t;
  throw new Error(`this computer (${platform}, ${arch}) is not supported by the desktop app (macOS, Linux x64/arm64, Windows x64)`);
}

/** `<cache>/desktop`: runtime folders and nothing else. `cache` is the hub's cache root (`$XDG_CACHE_HOME/claude-ui`, Windows `%LOCALAPPDATA%\claude-ui\cache`). */
export const desktopRoot = (cache: string) => join(cache, "desktop");
/** One runtime per app build and SDK version: the folder name carries both, so an update never edits a runtime a running daemon uses. */
export const runtimeDir = (cache: string, appVersion: string, sdkVersion: string) => join(desktopRoot(cache), `${appVersion}-${sdkVersion}`);
/** `<runtime>/ready` is written last, inside the folder that is renamed into place: present means complete. */
export const runtimeReady = (runtime: string) => existsSync(join(runtime, "ready"));
/** The folder whose `node_modules` holds the SDK: cli.js must be a real file in it (Node resolves modules from the real path). */
export const runtimeApp = (runtime: string) => join(runtime, "app");

export type LayoutOp = { from: string; to: string };
/**
 * What the runtime app folder holds from the bundled copy (`res` = the app's daemon folder, `app` = the runtime's app folder). All real copies:
 * an update or a move of the app replaces or removes `res`, and a daemon that still runs must keep its web app (30 MB next to a 200 MB Claude Code).
 */
export function layoutPlan(res: string, app: string): LayoutOp[] {
  const copy = (from: string, to: string) => ({ from: join(res, from), to: join(app, to) });
  return [
    copy("dist/side/cli.js", "dist/cli.js"),
    copy("dist/side/cli-holder.js", "dist/cli-holder.js"),
    ...["web", "plugins", "docs", "side"].map((d) => copy(`dist/${d}`, `dist/${d}`)),
    copy("package.json", "package.json"),
    copy("node_modules/node-pty", "node_modules/node-pty"),
  ];
}

/** On Windows the system bsdtar: a `tar` of Git for Windows earlier on the PATH is GNU tar, which reads the `C:` of a path as a remote host. */
export const tarCommand = (platform = process.platform, root = process.env.SystemRoot, exists = existsSync) => {
  if (platform !== "win32") return "tar";
  const system = join(root || "C:\\Windows", "System32", "tar.exe");
  return exists(system) ? system : "tar";
};

function untar(file: string, into: string) {
  // bsdtar (macOS, Windows 10+ tar.exe) and GNU tar both read a .tgz with -xzf.
  const r = spawnSync(tarCommand(), ["-xzf", file, "-C", into], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`could not unpack ${file} (${(r.stderr || r.error?.message || `tar exit ${r.status}`).trim().split("\n")[0]})`);
}

/** The two registry parts of the runtime: the Agent SDK and the Claude Code binary of the SDK version this build was made with. */
export function runtimeParts(target: DesktopTarget, sdkVersion: string): Part[] {
  return [
    { file: "sdk.tgz", label: "the Claude Agent SDK", registryPackage: { name: "@anthropic-ai/claude-agent-sdk", version: sdkVersion } },
    { file: "claude.tgz", label: "Claude Code", registryPackage: { name: `@anthropic-ai/${packageOf(target)}`, version: sdkVersion } },
  ];
}

export type PrepareOptions = {
  /** `<resources>/app` of the bundle. */
  res: string;
  cache: string;
  target: DesktopTarget;
  appVersion: string;
  sdkVersion: string;
  registry?: string;
  fetch?: typeof fetch;
  platform?: NodeJS.Platform;
  /** Called once, before the first download. */
  onDownload?: () => void;
  /** Called when the SDK and Claude Code are copied from another build's runtime instead (slow on a slow disk). */
  onCopy?: () => void;
};

/** Makes the runtime of this build ready (see module comment) and returns its app folder. Nothing is fetched when it is ready already. */
export async function prepareRuntime(o: PrepareOptions): Promise<string> {
  const runtime = runtimeDir(o.cache, o.appVersion, o.sdkVersion);
  if (runtimeReady(runtime)) return runtimeApp(runtime);
  const root = desktopRoot(o.cache);
  mkdirSync(root, { recursive: true });
  const partsDir = join(root, `parts-${o.sdkVersion}`);
  const packages = ["claude-agent-sdk", packageOf(o.target)] as const;
  // Another build with the same SDK has both packages unpacked: no download.
  const donor = readdirSync(root).filter((n) => n.endsWith(`-${o.sdkVersion}`)).map((n) => join(root, n)).find((d) => runtimeReady(d) && packages.every((p) => existsSync(join(runtimeApp(d), "node_modules", "@anthropic-ai", p, "package.json"))));
  if (donor) o.onCopy?.();
  const got = donor ? {} : await ensureParts({ dir: partsDir, parts: runtimeParts(o.target, o.sdkVersion), registry: o.registry, fetch: o.fetch, onDownload: o.onDownload });
  const work = mkdtempSync(join(root, `${o.appVersion}-${o.sdkVersion}.partial-`));
  try {
    const app = runtimeApp(work);
    for (const step of layoutPlan(o.res, app)) {
      mkdirSync(dirname(step.to), { recursive: true });
      cpSync(step.from, step.to, { recursive: true });
    }
    for (const [i, name] of packages.entries()) {
      if (donor) {
        cpSync(join(runtimeApp(donor), "node_modules", "@anthropic-ai", name), join(app, "node_modules", "@anthropic-ai", name), { recursive: true });
        continue;
      }
      const tmp = mkdtempSync(join(work, "unpack-"));
      untar(got[["sdk.tgz", "claude.tgz"][i]!]!, tmp);
      const to = join(app, "node_modules", "@anthropic-ai", name);
      mkdirSync(dirname(to), { recursive: true });
      renameSync(join(tmp, "package"), to);
      rmSync(tmp, { recursive: true, force: true });
    }
    if ((o.platform ?? process.platform) !== "win32") chmodSync(join(app, "node_modules", "@anthropic-ai", packageOf(o.target), "claude"), 0o755);
    writeFileSync(join(work, "ready"), `${o.appVersion} ${o.sdkVersion}\n`);
    // A folder without `ready` is a leftover of a killed run: replace it.
    rmSync(runtime, { recursive: true, force: true });
    renameSync(work, runtime);
  } catch (e) {
    rmSync(work, { recursive: true, force: true });
    throw e;
  }
  // The verified tarballs are not needed after the unpack (Claude Code alone is ~200 MB).
  rmSync(partsDir, { recursive: true, force: true });
  return runtimeApp(runtime);
}

/** Removes runtime folders (and leftovers of killed runs) except `current` and the `keep` newest other ready ones (the previous build). */
export function pruneRuntimes(cache: string, current: string, keep = 1) {
  const root = desktopRoot(cache);
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return;
  }
  const ready = names.filter((n) => n !== current && !n.includes(".partial-") && !n.startsWith("parts-") && runtimeReady(join(root, n))).map((n) => ({ n, t: statSync(join(root, n)).mtimeMs })).sort((a, b) => b.t - a.t);
  const stay = new Set([current, ...ready.slice(0, keep).map((r) => r.n)]);
  for (const n of names) {
    if (stay.has(n)) continue;
    const dir = join(root, n);
    // A partial of a live run is young; a killed run's is older than an hour.
    if (n.includes(".partial-") && Date.now() - statSync(dir).mtimeMs < 3_600_000) continue;
    if (n.startsWith("parts-") && Date.now() - statSync(dir).mtimeMs < 3_600_000) continue;
    rmSync(dir, { recursive: true, force: true });
  }
}

/** macOS: the `.app` folder that holds `res` (`<App>.app/Contents/Resources/app`), or undefined (not a bundle: a dev build). */
export const appBundle = (res: string) => /^(.*?\.app)\/Contents\//.exec(res)?.[1];
/** macOS runs a quarantined app that was not moved (opened from the DMG or Downloads) from a read-only random copy: App Translocation. */
export const translocated = (path: string) => path.includes("/AppTranslocation/");
/**
 * macOS, unsigned build (docs/desktop-release.md): a downloaded DMG gives every file of the app the quarantine flag. "Open Anyway" clears the
 * check for the app, not for node-pty's `pty.node` that Node loads later: Gatekeeper blocks it and the daemon exits. Every start removes the flag
 * from the app's own files and from the runtime copy of node-pty (copied with the flag). Errors are ignored: a folder of another owner keeps it.
 */
export function clearQuarantine(paths: string[], run = (p: string) => spawnSync("xattr", ["-dr", "com.apple.quarantine", p], { stdio: "ignore" })) {
  for (const p of paths) if (existsSync(p)) run(p);
}

const SIGNALS: NodeJS.Signals[] = process.platform === "win32" ? ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] : ["SIGINT", "SIGTERM", "SIGHUP"];

/** The app passes it and holds the other end of stdin: when that closes the app is gone, however it ended, and its daemon ends too (ADR 0019). */
export const APP_FLAG = "--app-stdin";
/**
 * Set for the daemon on Windows, whose stdin this script then holds: its end is the quit. Windows has no SIGTERM and kills the daemon at once when this
 * script exits; a killed daemon leaves its CLIs and their holder running on the app's node.exe, which an update must replace.
 */
export const QUIT_ON_STDIN = "CLAUDE_UI_QUIT_ON_STDIN";
/** Without this an app that crashed or was force-quit leaves its daemon, and the next app (a newer version) would attach to the old one. */
export function onAppGone(stdin: NodeJS.ReadableStream & { unref?: () => void }, gone: () => void) {
  let done = false;
  const once = () => void (done || ((done = true), gone()));
  stdin.on("end", once).on("close", once).on("error", once).resume();
  // Must not keep this process alive when the daemon has ended by itself: the app waits for its exit code.
  stdin.unref?.();
}

/** The entry of `dist/desktop-boot.js`: prints `CLAUDE_UI_DESKTOP phase=download|copy|start`, `pid=<daemon>` and `error=<sentence>` lines for the app, then runs the daemon. Resolves to the exit code. */
export async function main(argv: string[], here: string): Promise<number> {
  const say = (s: string) => process.stdout.write(`CLAUDE_UI_DESKTOP ${s}\n`);
  const windows = process.platform === "win32";
  let child: ChildProcess | undefined;
  // Before the runtime is ready there is no daemon to end.
  if (argv.includes(APP_FLAG)) onAppGone(process.stdin, () => (!child ? process.exit(0) : windows ? child.stdin?.end() : child.kill("SIGTERM")));
  try {
    const res = join(here, "..");
    const target = desktopTarget(process.platform, process.arch);
    const sdkVersion: string = JSON.parse(readFileSync(join(res, "dist", "side", "side.json"), "utf8")).sdk;
    // `build` (scripts/stage.mjs of the desktop app): a rebuild of the same version gets its own runtime, not the copies of the build before.
    const pkg: { version: string; build?: string } = JSON.parse(readFileSync(join(res, "package.json"), "utf8"));
    const appVersion = pkg.build ? `${pkg.version}-${pkg.build}` : pkg.version;
    const cache = dirname(sideCacheDir());
    const bundle = process.platform === "darwin" ? appBundle(res) : undefined;
    if (bundle && translocated(bundle)) throw new Error("macOS runs Claude UI from a read-only copy: move Claude UI to the Applications folder and open it from there");
    if (bundle) clearQuarantine([bundle]);
    const app = await prepareRuntime({ res, cache, target, appVersion, sdkVersion, onDownload: () => say("phase=download"), onCopy: () => say("phase=copy") });
    if (bundle) clearQuarantine([join(app, "node_modules", "node-pty")]);
    say("phase=start");
    const daemon = (child = spawn(process.execPath, [join(app, "dist", "cli.js"), ...argv.filter((a) => a !== APP_FLAG)], {
      stdio: [windows ? "pipe" : "ignore", "inherit", "inherit"],
      windowsHide: true,
      env: windows ? { ...process.env, [QUIT_ON_STDIN]: "1" } : process.env,
    }));
    daemon.stdin?.on("error", () => {});
    // Tells the app which daemon is its own: a daemon of the user may start meanwhile, and the app must never stop that one.
    if (daemon.pid) say(`pid=${daemon.pid}`);
    const forward = (sig: NodeJS.Signals) => daemon.kill(sig);
    SIGNALS.forEach((s) => process.on(s, forward));
    setTimeout(() => pruneRuntimes(cache, `${appVersion}-${sdkVersion}`), 30_000).unref();
    return await new Promise<number>((resolve) => {
      daemon.on("error", (err) => (say(`error=${err.message}`), resolve(3)));
      daemon.on("exit", (code, signal) => resolve(code ?? (signal === "SIGTERM" ? 143 : signal === "SIGINT" ? 130 : signal === "SIGHUP" ? 129 : 1)));
    });
  } catch (e) {
    say(`error=${(e as Error).message.replace(/\s+/g, " ").replace(/\.$/, "")}`);
    return 3;
  }
}
