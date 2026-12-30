// The side bundle (docs/spec.md "Sides"): the hub assembles, per target (linux-x64, linux-arm64 with glibc; darwin-x64, darwin-arm64 for SSH hosts), one tar with
// everything the side runs on, so the container needs no Node.js, npm, network or build tools. Parts, each fetched from its
// official source and checked before any use (also when cached): the Node.js runtime (nodejs.org, pinned version and SHA-256 from
// its SHASUMS256.txt), node-pty with its N-API prebuilds (npm registry, pinned sha512 integrity) and the Claude Code binary
// and the Agent SDK's JS (`@anthropic-ai/claude-agent-sdk-<target>` and `@anthropic-ai/claude-agent-sdk` of the SDK version
// this build was made with, npm registry, the registry's integrity). The side JS is this build's dist/side (build.mjs), with its
// inlined packages' license texts. Nothing is re-hosted: the hub downloads, the container gets a copy.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NODE_MIN } from "@claude-ui/protocol";
import { REGISTRY } from "./update.ts";

export type BundleTarget = "linux-x64" | "linux-arm64" | "darwin-x64" | "darwin-arm64";

/** Node.js runtime of the bundle. SHA-256 values from https://nodejs.org/dist/v<version>/SHASUMS256.txt (update both on a bump). */
export const NODE = {
  version: "24.22.1",
  sha256: {
    "linux-x64": "eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c",
    "linux-arm64": "33c37be234ba8bee041961047b19160f4d7d0f164e8e246f78bdd10feff148b3",
    "darwin-x64": "d132557e7ee2b85af08b0c8c34338e65c6430f2238d01f727728ef42dc83b035",
    "darwin-arm64": "89c682593d76cd44233fa53b1563264e7de9cbb189cad169135c5b4fadfbc0a7",
  } satisfies Record<BundleTarget, string>,
};
/** SHA-256 of `node-v<NODE.version>-win-x64.zip` (SHASUMS256.txt), used only by the desktop app's staging script (packages/desktop/scripts/stage.mjs): the Sides have no Windows bundle. */
export const NODE_WIN_X64_ZIP_SHA256 = "d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5";
/** node-pty with Linux (N-API, glibc 2.28+) and macOS prebuilds in its npm tarball; the hub's own node-pty 1.1.0 has none for Linux. */
export const PTY = { name: "node-pty", version: "1.2.0-beta.15", integrity: "sha512-vORSzHXi4Ofl7HemVWpuudLqCPdaQb4LfpRCUpE5HPxhp4JYscl8zZwxh11p26v2wvW24WMwnMfLjhRLixrfxA==" };
/** Oldest glibc the Node.js and node-pty binaries run on. */
const MIN_GLIBC = [2, 28] as const;

/**
 * Read-only sh lines that print the container's target as `CLAUDE_UI_CHECK` lines: arch (`uname -m`), libc (glibc, musl,
 * unknown), the glibc version and whether libstdc++ (the C++ runtime Node.js and node-pty link) is there. Part of the check script.
 */
const TARGET_PROBE_BASE = [
  "emit() { printf 'CLAUDE_UI_CHECK %s=%s\\n' \"$1\" \"$2\"; }",
  'emit arch "$(uname -m 2>/dev/null)"',
  'g=$(getconf GNU_LIBC_VERSION 2>/dev/null); m=; for f in /lib/ld-musl-* /usr/lib/ld-musl-*; do [ -e "$f" ] && m=1; done',
  'if [ -n "$g" ]; then emit libc glibc; emit glibc "${g#glibc }"',
  'elif [ -n "$m" ] || ldd --version 2>&1 | grep -qi musl; then emit libc musl',
  "elif v=$(ldd --version 2>&1 | head -n 1 | grep -o '[0-9][0-9]*\\.[0-9][0-9]*$') && [ -n \"$v\" ]; then emit libc glibc; emit glibc \"$v\"",
  "else emit libc unknown; fi",
  'c=0; for f in /lib/*/libstdc++.so.6 /usr/lib/*/libstdc++.so.6 /lib64/libstdc++.so.6 /usr/lib64/libstdc++.so.6 /lib/libstdc++.so.6 /usr/lib/libstdc++.so.6; do [ -e "$f" ] && c=1; done; emit cxxrt "$c"',
];

/** nvm, as the setup script of a container sources it (a WSL distro's bash -lic reads .bashrc itself). One line for setup, check and probe. */
export const NVM_LINE = 'nvm="${NVM_DIR:-$HOME/.nvm}/nvm.sh"; [ -s "$nvm" ] && . "$nvm" >/dev/null 2>&1';

/**
 * Run by the candidate node itself (`node -e`, args: minimum version, arch or ""): prints NODE_OK_TOKEN when it is in range, on Linux, of the
 * bundle's arch (node-pty ships x64 and arm64 prebuilds only) and no Bun or Deno answering to the name `node`.
 */
export const NODE_OK_JS =
  'const v=process.versions,a=v.node.split(".").map(Number),m=process.argv[1].split(".").map(Number);let c=0;for(let i=0;i<3&&!c;i++)c=(a[i]||0)-(m[i]||0);process.stdout.write(c>=0&&(process.platform==="linux"||process.argv[3]==="posix"&&process.platform!=="win32")&&(!process.argv[2]||process.arch===process.argv[2])&&!v.bun&&!v.deno?"claude-ui-node-ok":"no")';
/** What NODE_OK_JS prints: the shell compares the output, not the exit code (a shim whose execPath is /bin/true exits 0 and prints nothing). */
export const NODE_OK_TOKEN = "claude-ui-node-ok";
/** `ver <node> <cli.js>`: the side's `--version` must print a version (a digit first), not just exit 0. */
export const VER_FN = 'ver() { case "$("$1" "$2" --version 2>/dev/null)" in [0-9]*|dev) return 0;; esac; return 1; }';

/**
 * `usable_node <arch>`: sets `n` to the real binary of the `node` found by `command -v` (its `process.execPath`, not a shim) when
 * that is a regular executable that runs by itself and passes NODE_OK_JS; else fails with `n` empty. The side later runs `$n` directly.
 */
export const USABLE_NODE_FN = `usable_node() { n=; command -v node >/dev/null 2>&1 || return 1; p=$(node -p process.execPath 2>/dev/null) && [ -f "$p" ] && [ -x "$p" ] && [ "$("$p" -e '${NODE_OK_JS}' '${NODE_MIN}' "$1" "$2" 2>/dev/null)" = '${NODE_OK_TOKEN}' ] && n=$p; }`;
/** The arch name of the bundle target as `process.arch` says it (empty: unknown, no arch check). */
const NODE_ARCH_LINES = 'case "$(uname -m)" in x86_64|amd64) na=x64;; aarch64|arm64) na=arm64;; *) na=;; esac';
const NODE_PROBE_LINES = [USABLE_NODE_FN, NODE_ARCH_LINES, 'usable_node "$na" && emit foundnode 1 || emit foundnode 0'];
export const TARGET_PROBE_LINES = [...TARGET_PROBE_BASE, ...NODE_PROBE_LINES];
/** The probe lines of an SSH host: its Node.js may be a macOS or BSD one (`posix`): the npm install and a darwin bundle run on it. */
export const TARGET_PROBE_LINES_POSIX = TARGET_PROBE_LINES.map((l) => l.replace('usable_node "$na" &&', 'usable_node "$na" posix &&'));
export const TARGET_PROBE = TARGET_PROBE_LINES.join("\n");
/** The probe of a container: nvm first, like its setup script. */
export const DOCKER_PROBE = [NVM_LINE, ...TARGET_PROBE_LINES].join("\n");

export type ContainerTarget = { arch: string; libc: "glibc" | "musl" | "unknown"; glibc?: string; cxxRuntime: boolean; /** A Node.js in range is in the target (the bundle then leaves its own out). */ node?: boolean; /** `uname -s` (SSH hosts only; absent: Linux). */ os?: string };

/** The target from `CLAUDE_UI_CHECK` lines (other lines are shell noise); undefined without an arch line. */
export function parseTarget(out: string): ContainerTarget | undefined {
  const kv = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^CLAUDE_UI_CHECK ([a-zA-Z0-9]+)=(.*)$/.exec(line.trim());
    if (m) kv.set(m[1]!, m[2]!.trim());
  }
  const arch = kv.get("arch");
  if (!arch) return undefined;
  const libc = kv.get("libc");
  return { arch, libc: libc === "glibc" || libc === "musl" ? libc : "unknown", ...(kv.get("glibc") && { glibc: kv.get("glibc") }), cxxRuntime: kv.get("cxxrt") === "1", ...(kv.has("foundnode") && { node: kv.get("foundnode") === "1" }), ...(kv.get("os") && { os: kv.get("os") }) };
}

/**
 * The bundle that runs in a container, or why none does (a plain phrase: "the container uses musl ..."): then the side installs with npm.
 * `os` (an SSH host's `uname -s`; absent: Linux): macOS (Darwin) gets a darwin bundle with no libc check; any other non-Linux OS none.
 */
export function bundleTargetOf(t: Partial<ContainerTarget>, noun: "container" | "distro" | "host" = "container"): { target: BundleTarget } | { reason: string } {
  const mac = t.os === "Darwin";
  if (t.os && !mac && t.os !== "Linux") return { reason: `the ${noun} runs ${t.os}; the bundle covers Linux and macOS only` };
  const arch = t.arch === "x86_64" || t.arch === "amd64" ? "x64" : t.arch === "aarch64" || t.arch === "arm64" ? "arm64" : undefined;
  if (!arch) return { reason: `the ${noun}'s CPU (${t.arch || "unknown"}) has no bundle (x86_64 and aarch64 only)` };
  if (mac) return { target: `darwin-${arch}` };
  if (t.libc === "musl") return { reason: `the ${noun} uses musl (for example Alpine); the bundle needs glibc` };
  if (t.libc !== "glibc") return { reason: `the ${noun}'s C library could not be detected; the bundle needs glibc` };
  const [maj, min] = (t.glibc ?? "").split(".").map(Number);
  if (maj === undefined || min === undefined || Number.isNaN(maj) || Number.isNaN(min) || maj < MIN_GLIBC[0] || (maj === MIN_GLIBC[0] && min < MIN_GLIBC[1]))
    return { reason: `the ${noun}'s glibc ${t.glibc || "version is unknown"}${t.glibc ? " is older than" : "; the bundle needs"} ${MIN_GLIBC.join(".")}` };
  if (!t.cxxRuntime) return { reason: `the ${noun} has no libstdc++ (the C++ runtime Node.js needs)` };
  return { target: `linux-${arch}` };
}

/** Why a container or distro installs with npm when the bundle is not used, or the bundle target. `build`: this claude-ui's dist/side. */
export function installMethodOf(target: Partial<ContainerTarget> | undefined, build: boolean, noun: "container" | "distro" | "host" = "container"): { method: "bundle"; target: BundleTarget; node: "found" | "pinned" } | { method: "npm"; reason: string } {
  if (!build) return { method: "npm", reason: `this claude-ui build has no ${noun} bundle (build it again with npm start or npm run build)` };
  const t = bundleTargetOf(target ?? {}, noun);
  return "target" in t ? { method: "bundle", target: t.target, node: target?.node ? "found" : "pinned" } : { method: "npm", reason: t.reason };
}

/** Where the hub keeps verified parts: `$XDG_CACHE_HOME/claude-ui/side` (default ~/.cache), Windows `%LOCALAPPDATA%\claude-ui\cache\side`. */
export function sideCacheDir(env: NodeJS.ProcessEnv = process.env, home = homedir(), platform: NodeJS.Platform = process.platform) {
  if (platform === "win32") return join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "claude-ui", "cache", "side");
  return join(env.XDG_CACHE_HOME || join(home, ".cache"), "claude-ui", "side");
}

/** One downloaded part: a fixed URL with a pinned SHA-256, or a registry package (pinned integrity, else the registry's). */
export type Part = { file: string; label: string; url?: string; sha256?: string; integrity?: string; registryPackage?: { name: string; version: string } };

export const nodeDirName = (target: BundleTarget) => `node-v${NODE.version}-${target}`;
/** The target's arch as `process.arch` names it (`x64`, `arm64`). */
export const archOf = (target: BundleTarget) => target.slice(target.indexOf("-") + 1);
export const isDarwin = (target: BundleTarget) => target.startsWith("darwin-");
export const claudePackage = (target: BundleTarget) => `claude-agent-sdk-${target}`;

/** `node: "found"`: the target has its own Node.js in range, so the Node.js part is left out (nothing is fetched from nodejs.org). */
export function partsFor(target: BundleTarget, o: { sdkVersion: string; node?: "found" | "pinned" }): Part[] {
  return [
    ...(o.node === "found" ? [] : [{ file: "node.tar.gz", label: "Node.js", url: `https://nodejs.org/dist/v${NODE.version}/${nodeDirName(target)}.tar.gz`, sha256: NODE.sha256[target] }]),
    { file: "node-pty.tgz", label: "node-pty", registryPackage: { name: PTY.name, version: PTY.version }, integrity: PTY.integrity },
    { file: "sdk.tgz", label: "the Claude Agent SDK", registryPackage: { name: "@anthropic-ai/claude-agent-sdk", version: o.sdkVersion } },
    { file: "claude.tgz", label: "Claude Code", registryPackage: { name: `@anthropic-ai/${claudePackage(target)}`, version: o.sdkVersion } },
  ];
}

async function hashOf(file: string, algo: "sha256" | "sha512") {
  const h = createHash(algo);
  await pipeline(createReadStream(file), h);
  return h.digest(algo === "sha256" ? "hex" : "base64");
}
/** Whether `file` matches the part's checksum (sha256 hex, or an `sha512-<base64>` integrity). */
async function matches(file: string, c: { sha256?: string; integrity?: string }) {
  if (c.sha256) return (await hashOf(file, "sha256")) === c.sha256;
  const m = /^sha512-(.+)$/.exec(c.integrity ?? "");
  return !!m && (await hashOf(file, "sha512")) === m[1];
}

const DOWNLOAD_MS = 15 * 60_000;
async function download(f: typeof fetch, url: string, to: string) {
  const r = await f(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  await pipeline(Readable.fromWeb(r.body as import("node:stream/web").ReadableStream), createWriteStream(to));
}

/**
 * Makes every part present and verified in `dir`: a cached part that matches is used as it is; a missing or mismatching one is
 * copied from another version's folder when that has an equal one (`reuse`), else downloaded (`onDownload` once, before the first download) into a `.partial` file, checked, then renamed. A registry part's
 * integrity comes from the pin or from the registry (kept as `<file>.integrity` so a cached part is checked offline too).
 * Rejects with a full sentence naming the cause (could not download, checksum mismatch, could not keep it in the cache); a bad file is never kept.
 * Concurrent calls for the same `dir` and the same parts (two distros, a distro and a container) share one run: each caller's `onDownload` is
 * called once when that run starts a download. The `.partial` file name is unique per run.
 */
export function ensureParts(o: { dir: string; parts: Part[]; registry?: string; fetch?: typeof fetch; onDownload?: () => void }): Promise<Record<string, string>> {
  const key = `${resolve(o.dir)}|${o.parts.map((p) => p.file).join(",")}`;
  const running = inflight.get(key);
  if (running) {
    if (running.announced) o.onDownload?.();
    else if (o.onDownload) running.listeners.push(o.onDownload);
    return running.promise;
  }
  const entry: { announced: boolean; listeners: (() => void)[]; promise: Promise<Record<string, string>> } = { announced: false, listeners: o.onDownload ? [o.onDownload] : [], promise: undefined as never };
  entry.promise = ensureOnce({ ...o, onDownload: () => ((entry.announced = true), entry.listeners.forEach((l) => l())) }).finally(() => inflight.delete(key));
  inflight.set(key, entry);
  return entry.promise;
}
const inflight = new Map<string, { announced: boolean; listeners: (() => void)[]; promise: Promise<Record<string, string>> }>();
let partialSeq = 0;

/** Removes the files of `dir` that start with `prefix` and are older than `ageMs` (leftovers of a killed run: no live run writes one that old). */
export function removeStale(dir: string, prefix: string, ageMs: number) {
  try {
    for (const n of readdirSync(dir)) if (n.startsWith(prefix) && Date.now() - statSync(join(dir, n)).mtimeMs > ageMs) rmSync(join(dir, n), { force: true });
  } catch {
    // No folder, or a file that is gone already.
  }
}

/**
 * Copies an equal part from another version's folder (`<side cache>/<version>/<target>`) to `to`: most releases keep Node.js, node-pty and
 * the 160 MB Claude Code package. Only a copy that matches `check` counts; any failure means a download.
 */
async function reuse(dir: string, name: string, check: { sha256?: string; integrity?: string }, to: string): Promise<boolean> {
  const root = dirname(dirname(resolve(dir)));
  if (!isSideCache(root)) return false;
  let versions: string[] = [];
  try {
    versions = readdirSync(root);
  } catch {}
  for (const v of versions) {
    const from = join(root, v, basename(dir), name);
    if (v === basename(dirname(resolve(dir))) || !existsSync(from)) continue;
    try {
      // Another package version: no need to hash it.
      if (check.integrity && existsSync(`${from}.integrity`) && readFileSync(`${from}.integrity`, "utf8").trim() !== check.integrity) continue;
      await copyFile(from, to);
      if (await matches(to, check)) return true;
    } catch {
      // Pruned meanwhile or not readable: the next one, else a download.
    }
    rmSync(to, { force: true });
  }
  return false;
}

const NO_COPY = "has no verified copy of it";
async function ensureOnce(o: { dir: string; parts: Part[]; registry?: string; fetch?: typeof fetch; onDownload?: () => void }): Promise<Record<string, string>> {
  const f = o.fetch ?? fetch;
  const registry = (o.registry ?? REGISTRY).replace(/\/+$/, "");
  const out: Record<string, string> = {};
  let announced = false;
  let label = "the parts";
  try {
    mkdirSync(o.dir, { recursive: true });
    for (const p of o.parts) {
      label = p.label;
      const file = join(o.dir, p.file);
      const saved = join(o.dir, `${p.file}.integrity`);
      const partial = `${file}.partial-${process.pid}-${++partialSeq}`;
      const known = p.sha256 || p.integrity ? { sha256: p.sha256, integrity: p.integrity } : existsSync(saved) ? { integrity: readFileSync(saved, "utf8").trim() } : undefined;
      if (known && existsSync(file) && (await matches(file, known))) {
        out[p.file] = file;
        continue;
      }
      removeStale(o.dir, `${p.file}.partial-`, 3_600_000);
      let url = p.url;
      let check = known && (p.sha256 || p.integrity) ? known : undefined;
      try {
        if (p.registryPackage) {
          const r = await f(`${registry}/${p.registryPackage.name.replace("/", "%2f")}/${p.registryPackage.version}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const meta = (await r.json()) as { dist?: { tarball?: string; integrity?: string } };
          url = meta.dist?.tarball;
          if (!url || !/^https?:\/\//.test(url)) throw new Error("the registry answer has no tarball");
          // A pinned integrity wins over the registry's.
          if (!check) {
            if (!meta.dist?.integrity?.startsWith("sha512-")) throw new Error("the registry answer has no sha512 integrity");
            check = { integrity: meta.dist.integrity };
          }
        }
        if (!check || !(await reuse(o.dir, p.file, check, partial))) {
          if (!announced) (announced = true), o.onDownload?.();
          await download(f, url!, partial);
        }
      } catch (e) {
        rmSync(partial, { force: true });
        if (isFsError(e)) throw e;
        throw new Partless(`the host could not download ${p.label} (${(e as Error).message.replace(/\.$/, "")}) and ${NO_COPY}`);
      }
      if (!check || !(await matches(partial, check))) {
        rmSync(partial, { force: true });
        throw new Partless(`the ${p.label} the host downloaded does not match its checksum (it was not used) and the host ${NO_COPY}`);
      }
      // rename replaces atomically: another hub may have put the same part there meanwhile, and a reader never sees a gap.
      try {
        renameSync(partial, file);
      } catch (e) {
        // Windows: the target is open by a reader. A verified file already there is as good.
        rmSync(partial, { force: true });
        if (!existsSync(file) || !(await matches(file, check))) throw e;
      }
      if (!p.sha256 && !p.integrity) writeFileSync(saved, check.integrity!);
      out[p.file] = file;
    }
  } catch (e) {
    if (e instanceof Partless) throw new Error(e.message);
    const err = e as NodeJS.ErrnoException;
    throw new Error(`the host could not keep ${label} in its cache ${o.dir} (${err.code ?? err.message})`);
  }
  return out;
}
/** An error that already is the final sentence (not a file system error to wrap). */
class Partless extends Error {}
/** A file system error (has a syscall); network and HTTP errors have none. */
const isFsError = (e: unknown) => typeof (e as NodeJS.ErrnoException).syscall === "string";

/** Whether every part file is in `dir` (a registry part without a pinned integrity also has its `.integrity`). No hashing: the start verifies. */
export function partsCached(dir: string, parts: Part[]): boolean {
  return parts.every((p) => existsSync(join(dir, p.file)) && (p.sha256 || p.integrity || existsSync(join(dir, `${p.file}.integrity`))));
}

export const safeKey = (key: string) => key.replace(/[^\w.-]/g, "_");

/** The bundle's parts of a check (`install.parts`): in the host's cache, or the start downloads them. */
export function bundleParts(src: { cacheRoot: string; version: string; parts?: typeof partsFor }, m: { target: BundleTarget; node: "found" | "pinned" }, sdkVersion: string): "cached" | "download" {
  return partsCached(join(src.cacheRoot, safeKey(src.version), m.target), (src.parts ?? partsFor)(m.target, { sdkVersion, node: m.node })) ? "cached" : "download";
}

/** The reason text of a probe that did not run (`code` null: no answer in time): wsl.exe or docker exec failed, not "target not covered". */
export function probeFailReason(probe: { code: number | null; stderr: string }, noun: "container" | "distro" | "host"): string {
  const err = probe.stderr.replace(/\0/g, "").trim().split(/\r?\n/).pop()?.trim().replace(/\.$/, "");
  return `the ${noun} did not answer the target probe (${probe.code === null ? err || "no answer in time" : err || `exit code ${probe.code}`})`;
}

/** One tar entry: a file on disk or bytes. Names are ASCII, at most 100 characters. */
export type TarEntry = { name: string; path?: string; data?: Buffer };

function tarHeader(name: string, size: number) {
  if (Buffer.byteLength(name) > 100 || !/^[\x20-\x7e]+$/.test(name)) throw new Error(`tar: bad name ${name}`);
  const h = Buffer.alloc(512);
  const put = (s: string, at: number, len: number) => h.write(s, at, len, "ascii");
  const oct = (n: number, len: number) => n.toString(8).padStart(len - 1, "0") + "\0";
  put(name, 0, 100);
  put(oct(0o644, 8), 100, 8);
  put(oct(0, 8), 108, 8);
  put(oct(0, 8), 116, 8);
  put(oct(size, 12), 124, 12);
  put(oct(Math.floor(Date.now() / 1000), 12), 136, 12);
  put("        ", 148, 8);
  put("0", 156, 1);
  put("ustar\0", 257, 6);
  put("00", 263, 2);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return h;
}

/** Writes a plain (uncompressed) ustar archive: regular files only. */
export async function writeTar(out: string, entries: TarEntry[]) {
  const ws = createWriteStream(out);
  const write = (b: Buffer) => new Promise<void>((res, rej) => ws.write(b, (e) => (e ? rej(e) : res())));
  try {
    for (const e of entries) {
      const size = e.data ? e.data.length : statSync(e.path!).size;
      await write(tarHeader(e.name, size));
      if (e.data) await write(e.data);
      else for await (const chunk of createReadStream(e.path!)) await write(chunk as Buffer);
      if (size % 512) await write(Buffer.alloc(512 - (size % 512)));
    }
    await write(Buffer.alloc(1024));
  } finally {
    await new Promise<void>((res) => ws.end(res));
  }
}

/**
 * The bundle tar: the parts as they were downloaded (the container unpacks them), the side JS (`dist/side`, without its
 * side.json) and its `plugins` folder (the visualize skill) under `app/dist/` and a package.json (name, version, ESM) under `app/`. Written to a new file in `outDir`.
 */
export async function assembleBundle(o: { partFiles: Record<string, string>; sideDir: string; version: string; outDir: string }) {
  mkdirSync(o.outDir, { recursive: true });
  const out = join(o.outDir, `bundle-${process.pid}-${Date.now()}.tar`);
  const js = readdirSync(o.sideDir).filter((f) => f.endsWith(".js") || f === "THIRD_PARTY_LICENSES.txt").sort();
  const pdir = join(o.sideDir, "plugins");
  const plugins = existsSync(pdir) ? readdirSync(pdir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(pdir, join(e.parentPath, e.name))).sort() : [];
  try {
    await writeTar(out, [
      ...Object.entries(o.partFiles).map(([name, path]) => ({ name, path })),
      ...js.map((f) => ({ name: `app/dist/${f}`, path: join(o.sideDir, f) })),
      ...plugins.map((rel) => ({ name: `app/dist/plugins/${rel.split(sep).join("/")}`, path: join(o.sideDir, "plugins", rel) })),
      { name: "app/package.json", data: Buffer.from(JSON.stringify({ name: "claude-code-ui", version: o.version, type: "module" })) },
    ]);
  } catch (e) {
    rmSync(out, { force: true });
    throw e;
  }
  return out;
}

/** This build's side JS: `dist/side` with `cli.js` and `side.json` (`{sdk}`: the SDK version it bundles); undefined when it has none. */
export function sideBuild(pkgDir: string): { dir: string; sdkVersion: string } | undefined {
  const dir = join(pkgDir, "dist", "side");
  try {
    const sdk = (JSON.parse(readFileSync(join(dir, "side.json"), "utf8")) as { sdk?: unknown }).sdk;
    if (typeof sdk === "string" && /^\d+\.\d+\.\d+[\w.+-]*$/.test(sdk) && existsSync(join(dir, "cli.js"))) return { dir, sdkVersion: sdk };
  } catch {
    // No side build (older build or a build that is running).
  }
  return undefined;
}

const PRUNE_AFTER_MS = 7 * 24 * 3_600_000;
/** Marks `<cacheRoot>/<version>` as used now (a prune of another hub leaves it for 7 days). Never throws. */
export function markUsed(cacheRoot: string, version: string) {
  try {
    mkdirSync(join(cacheRoot, version), { recursive: true });
    const mark = join(cacheRoot, version, ".used");
    writeFileSync(mark, "");
    utimesSync(mark, new Date(), new Date());
  } catch {
    // The cache is read-only or gone: the mark is a convenience.
  }
}

/** claude-ui's own side cache only (`.../claude-ui/side`, Windows `...\claude-ui\cache\side`): a prune deletes folders, so any other path is refused. */
const isSideCache = (root: string) => basename(root) === "side" && resolve(root).split(sep).includes("claude-ui");

/**
 * Removes the version folders of `cacheRoot` (`<cacheRoot>/<version>`) that were not used for 7 days. Never `keep` (the current
 * version), never anything that is not a real folder directly in `cacheRoot` (files, symlinks), never any other root.
 * Last use: mtime of `<n>/.used`, else of the folder (caches of older builds). A running side never reads the cache (Docker got a
 * tar copy, WSL unpacked or hard-linked into the distro), so 7 days unused is safe; a wrong prune costs one re-download.
 */
export function pruneCache(cacheRoot: string, keep: string, now = Date.now()) {
  if (!keep || !isSideCache(cacheRoot)) return;
  try {
    for (const n of readdirSync(cacheRoot)) {
      if (n === keep || n === "." || n === ".." || n !== basename(n)) continue;
      const d = join(cacheRoot, n);
      const st = lstatSync(d);
      if (!st.isDirectory()) continue;
      let used = st.mtimeMs;
      try {
        used = statSync(join(d, ".used")).mtimeMs;
      } catch {
        // No mark: the folder's own time.
      }
      if (now - used > PRUNE_AFTER_MS) rmSync(d, { recursive: true, force: true });
    }
  } catch {
    // No cache yet.
  }
}
