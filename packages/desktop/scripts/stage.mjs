// Stages what the desktop app bundles (docs/spec.md "Desktop app", ADR 0019); run by Tauri's before-build and before-dev commands (`npm run stage`):
//   src-tauri/binaries/node-<target triple>[.exe]   the Node.js runtime, the sidecar (externalBin)
//   src-tauri/resources/app/                         this build's daemon JS (dist/side), web app, plugins, docs, node-pty, licenses
// Not staged: the Claude Agent SDK and Claude Code (downloaded on the user's first start, see desktop-boot.ts).
// Every download is checked against a pinned checksum (Node.js SHA-256, node-pty sha512) and cached in packages/desktop/.cache.
// Needs Node.js >= 22.18 (reads the pins from the TypeScript source of the daemon) and a `tar` that reads .tar.gz and .zip (bsdtar, Windows 10+ tar.exe).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const repo = at("../../..");
const ui = join(repo, "packages", "claude-ui");
const tauri = at("../src-tauri");
const cache = at("../.cache");
const { NODE, PTY, NODE_WIN_X64_ZIP_SHA256 } = await import(new URL("../../daemon/src/side-bundle.ts", import.meta.url).href);

// Rust target triple -> the platform names Node.js (`<os>-<arch>` of its downloads) and node-pty (prebuilds/<platform>-<arch>) use.
const TARGETS = {
  "aarch64-apple-darwin": { platform: "darwin-arm64", node: "tar.gz" },
  "x86_64-apple-darwin": { platform: "darwin-x64", node: "tar.gz" },
  "x86_64-unknown-linux-gnu": { platform: "linux-x64", node: "tar.gz" },
  "aarch64-unknown-linux-gnu": { platform: "linux-arm64", node: "tar.gz" },
  "x86_64-pc-windows-msvc": { platform: "win32-x64", node: "zip" },
};
const triple = process.env.TAURI_ENV_TARGET_TRIPLE || execFileSync("rustc", ["--print", "host-tuple"], { encoding: "utf8" }).trim();
const target = TARGETS[triple];
if (!target) throw new Error(`stage: no desktop bundle for the target ${triple} (${Object.keys(TARGETS).join(", ")})`);
console.log(`stage: ${triple} (${target.platform})`);
const exe = target.platform.startsWith("win32") ? ".exe" : "";
mkdirSync(cache, { recursive: true });

const sha = (file, algo) => createHash(algo).update(readFileSync(file)).digest(algo === "sha256" ? "hex" : "base64");
async function fetchChecked(url, file, check) {
  const ok = () => existsSync(file) && check(file);
  if (ok()) return file;
  console.log(`stage: downloading ${url}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`stage: ${url} answered HTTP ${r.status}`);
  const partial = `${file}.partial-${process.pid}`;
  writeFileSync(partial, Buffer.from(await r.arrayBuffer()));
  if (!check(partial)) {
    rmSync(partial, { force: true });
    throw new Error(`stage: ${url} does not match its pinned checksum`);
  }
  renameSync(partial, file);
  return file;
}
// On Windows the tar of Git Bash (GNU tar) reads `D:\...` as a host name: the system bsdtar is used (it also reads .zip).
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
const untar = (file, into, ...members) => execFileSync(TAR, ["-xf", file, "-C", into, ...members], { stdio: "inherit" });

// 1. The daemon JS, web app, plugins and docs.
if (!process.env.CLAUDE_UI_STAGE_SKIP_BUILD) execFileSync("npm", ["run", "build", "-w", "claude-code-ui"], { cwd: repo, stdio: "inherit", shell: process.platform === "win32" });
const res = join(tauri, "resources", "app");
rmSync(join(tauri, "resources"), { recursive: true, force: true });
mkdirSync(join(res, "dist"), { recursive: true });
cpSync(join(ui, "dist", "desktop-boot.js"), join(res, "dist", "desktop-boot.js"));
for (const d of ["side", "web", "plugins", "docs"]) cpSync(join(ui, "dist", d), join(res, "dist", d), { recursive: true });
// `type: module` makes the .js files ESM; the version names the runtime folder of the user's cache.
const version = JSON.parse(readFileSync(join(ui, "package.json"), "utf8")).version;
writeFileSync(join(res, "package.json"), `${JSON.stringify({ name: "claude-code-ui", version, type: "module" })}\n`);
for (const f of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) copyFileSync(join(repo, f), join(res, f));

// 2. node-pty: its npm tarball at the pinned version, only the files it loads (lib, prebuilds of this platform, package.json, license).
const ptyTgz = await fetchChecked(`https://registry.npmjs.org/${PTY.name}/-/${PTY.name}-${PTY.version}.tgz`, join(cache, `${PTY.name}-${PTY.version}.tgz`), (f) => `sha512-${sha(f, "sha512")}` === PTY.integrity);
const unpacked = mkdtempSync(join(tmpdir(), "claude-ui-pty-"));
try {
  untar(ptyTgz, unpacked);
  const src = join(unpacked, "package");
  const dst = join(res, "node_modules", PTY.name);
  mkdirSync(join(dst, "prebuilds"), { recursive: true });
  for (const f of ["package.json", "LICENSE"]) copyFileSync(join(src, f), join(dst, f));
  cpSync(join(src, "lib"), join(dst, "lib"), { recursive: true });
  if (!existsSync(join(src, "prebuilds", target.platform))) throw new Error(`stage: ${PTY.name}@${PTY.version} has no prebuild for ${target.platform}`);
  cpSync(join(src, "prebuilds", target.platform), join(dst, "prebuilds", target.platform), { recursive: true });
} finally {
  rmSync(unpacked, { recursive: true, force: true });
}

// 2b. macOS, APPLE_SIGNING_IDENTITY set ("-" is an ad-hoc signature): the native files of node-pty are signed here with the hardened runtime and the entitlements of
// Node (src-tauri/Entitlements.plist). Tauri signs the app and the sidecar itself but not Mach-O files inside resources, and notarization refuses unsigned ones.
const identity = process.env.APPLE_SIGNING_IDENTITY;
if (target.platform.startsWith("darwin") && identity) {
  const natives = join(res, "node_modules", PTY.name, "prebuilds", target.platform);
  for (const f of readdirSync(natives)) {
    const adhoc = identity === "-";
    execFileSync("codesign", ["--force", "--sign", identity, "--options", "runtime", "--timestamp" + (adhoc ? "=none" : ""), "--entitlements", join(tauri, "Entitlements.plist"), join(natives, f)], { stdio: "inherit" });
  }
  console.log(`stage: signed the native files of ${PTY.name} (${identity === "-" ? "ad-hoc" : "Developer ID"})`);
}

// 3. Node.js: the sidecar binary and its license.
const dir = `node-v${NODE.version}-${target.platform === "win32-x64" ? "win-x64" : target.platform}`;
const file = `${dir}.${target.node}`;
const sum = target.node === "zip" ? NODE_WIN_X64_ZIP_SHA256 : NODE.sha256[target.platform];
const nodeArchive = await fetchChecked(`https://nodejs.org/dist/v${NODE.version}/${file}`, join(cache, file), (f) => sha(f, "sha256") === sum);
const nodeOut = mkdtempSync(join(tmpdir(), "claude-ui-node-"));
try {
  untar(nodeArchive, nodeOut, `${dir}/${exe ? "node.exe" : "bin/node"}`, `${dir}/LICENSE`);
  mkdirSync(join(tauri, "binaries"), { recursive: true });
  const bin = join(tauri, "binaries", `node-${triple}${exe}`);
  copyFileSync(join(nodeOut, dir, exe ? "node.exe" : join("bin", "node")), bin);
  chmodSync(bin, 0o755);
  copyFileSync(join(nodeOut, dir, "LICENSE"), join(res, "NODE_LICENSE"));
} finally {
  rmSync(nodeOut, { recursive: true, force: true });
}
console.log("stage: done");
