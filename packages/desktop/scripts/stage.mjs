// Stages what the desktop app bundles (docs/spec.md "Desktop app", ADR 0019) into packages/desktop/stage; electron-builder copies it to the app's resources:
//   stage/node/node[.exe]   the Node.js runtime of the daemon
//   stage/daemon/           this build's daemon JS (dist/side), web app, plugins, docs, node-pty, licenses
// Usage: node scripts/stage.mjs [<platform>-<arch>], default this machine.
// Not staged: the Claude Agent SDK and Claude Code (downloaded on the user's first start, see desktop-boot.ts).
// Every download is checked against a pinned checksum (Node.js SHA-256, node-pty sha512) and cached in packages/desktop/.cache.
// Needs Node.js >= 22.18 (reads the pins from the TypeScript source of the daemon) and a `tar` that reads .tar.gz and .zip (bsdtar, Windows 10+ tar.exe).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const repo = at("../../..");
const ui = join(repo, "packages", "claude-ui");
const stage = at("../stage");
const cache = at("../.cache");
const { NODE, PTY, NODE_WIN_X64_ZIP_SHA256 } = await import(new URL("../../daemon/src/side-bundle.ts", import.meta.url).href);

// `<process.platform>-<process.arch>` of the app, as node-pty names its prebuilds.
const TARGETS = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64", "win32-x64"];
const target = process.argv[2] ?? `${process.platform}-${process.arch}`;
if (!TARGETS.includes(target)) throw new Error(`stage: no desktop bundle for ${target} (${TARGETS.join(", ")})`);
const windows = target === "win32-x64";
console.log(`stage: ${target}`);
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
const res = join(stage, "daemon");
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(res, "dist"), { recursive: true });
cpSync(join(ui, "dist", "desktop-boot.js"), join(res, "dist", "desktop-boot.js"));
for (const d of ["side", "web", "plugins", "docs"]) cpSync(join(ui, "dist", d), join(res, "dist", d), { recursive: true });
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
  if (!existsSync(join(src, "prebuilds", target))) throw new Error(`stage: ${PTY.name}@${PTY.version} has no prebuild for ${target}`);
  cpSync(join(src, "prebuilds", target), join(dst, "prebuilds", target), { recursive: true });
} finally {
  rmSync(unpacked, { recursive: true, force: true });
}

// 3. `type: module` makes the .js files ESM; version and build (a hash of the files above) name the runtime folder of the user's cache.
const hash = createHash("sha256");
for (const f of readdirSync(res, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort()) hash.update(relative(res, f)).update(readFileSync(f));
const version = process.env.CLAUDE_UI_DESKTOP_VERSION || JSON.parse(readFileSync(join(ui, "package.json"), "utf8")).version;
writeFileSync(join(res, "package.json"), `${JSON.stringify({ name: "claude-code-ui", version, build: hash.digest("hex").slice(0, 8), type: "module" })}\n`);

// 4. Node.js: the binary and its license.
const dir = `node-v${NODE.version}-${windows ? "win-x64" : target}`;
const file = `${dir}.${windows ? "zip" : "tar.gz"}`;
const sum = windows ? NODE_WIN_X64_ZIP_SHA256 : NODE.sha256[target];
const nodeArchive = await fetchChecked(`https://nodejs.org/dist/v${NODE.version}/${file}`, join(cache, file), (f) => sha(f, "sha256") === sum);
const nodeOut = mkdtempSync(join(tmpdir(), "claude-ui-node-"));
try {
  const member = windows ? "node.exe" : "bin/node";
  untar(nodeArchive, nodeOut, `${dir}/${member}`, `${dir}/LICENSE`);
  mkdirSync(join(stage, "node"), { recursive: true });
  const bin = join(stage, "node", windows ? "node.exe" : "node");
  copyFileSync(join(nodeOut, dir, member), bin);
  chmodSync(bin, 0o755);
  copyFileSync(join(nodeOut, dir, "LICENSE"), join(stage, "node", "LICENSE"));
} finally {
  rmSync(nodeOut, { recursive: true, force: true });
}
console.log("stage: done");
