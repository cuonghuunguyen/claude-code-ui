// WSL distros (Windows), running Linux Docker containers and SSH hosts (docs/spec.md "Sides", ADR 0009): the Hub also serves each of them
// through the Hub of that machine: `claude-ui side --attach` (the bridge, side-attach.ts) connects the stdio of wsl.exe, docker exec or ssh to the attach
// socket of the Hub there (or first starts one), and the wire protocol runs over it without HTTP. The hub routes each
// browser request to the side that owns its session, terminal or path; one URL, one pairing, one page for every side.
// Frames are JSON lines. hub -> side: {c, o} opens virtual connection c, {c, m} a client message, {c, x} closes it.
// side -> hub: {ready} once listening, {c, m} a server message, {push} a Web Push payload. Other stdout lines are ignored.
// Git of a WSL project the hub opened by its Windows path: hub -> side {g, git: {cwd, args, env, input?, timeout?, maxBuffer?, killTree?}} runs git in
// the side; side -> hub {g, out: <base64 stdout>, err, error?: {message, code?, killed, signal?}} answers it (`wsl-git.ts`).
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import type { Readable, Writable } from "node:stream";
import { perf, type PerfSpanHandle } from "./perf.ts";
import { DEFAULT_ENGINE, ENGINES, LOCAL_SIDE, NODE_MIN, sideNotRunning, type Engine, NODE_MIN_MAJOR, type ClientMessage, type PushPayload, type ServerMessage, type SettingsResult, type Settings, type SideCheck, type SideCheckFacts, type SideCheckReason, type SshAddResult, type DockerState, type SideInfo, type SidePhase, type SideSetup, type Worktree } from "@claude-ui/protocol";
import type { BundleSource, Exec } from "./docker-side.ts";
import type { GitRunOptions, GitRunOutput, GitRunner } from "./git-runner.ts";
import { SideGone } from "./wsl-git.ts";
import { kindOf, nameOf, NOUN, sideTarget, startOptIn } from "./side-kinds.ts";
import { archOf, isDarwin, safeKey, type BundleTarget } from "./side-bundle.ts";
import { bundleParts, installMethodOf, NVM_LINE, parseTarget, sideBuild, TARGET_PROBE_LINES, TARGET_PROBE_LINES_POSIX, USABLE_NODE_FN, VER_FN, type ContainerTarget } from "./side-bundle.ts";
import { HUB_PROBE, parseHub } from "./hub-probe.ts";
import { MEDIA_PIECE_TIMEOUT_MS } from "./media.ts";
import type { Push } from "./push.ts";
import { logPrefix, MAX_SIDE_LINE_CHARS, parseSideFrame, schemaOverlap, SIDE_SCHEMA, type Schema } from "./side-frame.ts";
import { routeOf, type Route } from "./side-routes.ts";
import type { SideSchedules } from "./side-schedules.ts";
import { knowsCodexCommit, sideSettings } from "./settings.ts";
import { accountResultOf, codexErrorOf, codexReplyOf, usageOf } from "./side-codex.ts";
import { marksOk } from "./back-marks.ts";
import { discussionsOk } from "./discussions.ts";
/** Server messages that stream before the reply of their request (`reqId`): a Side's are relayed until the reply or error. */
/** Minutes the Hub that an attach started on a Side keeps running with no Hub attached, no browser and no turn (the Grace period). */
export const SIDE_GRACE_MINUTES = 30;
const STREAMED: ReadonlySet<string> = new Set(["sessions.search.result", "project.clone.progress"]);
const isStreamed = (m: ServerMessage): m is Extract<ServerMessage, { type: "sessions.search.result" | "project.clone.progress" }> => STREAMED.has(m.type);

export { MAX_SIDE_LINE_CHARS };

/** A started side process: `wsl.exe -d <distro> ...` or `docker exec -i <name> ...` (tests: an in-process side). */
export type SideProcess = { stdin: Writable; stdout: Readable; stderr: Readable; kill(): void; on(event: "exit", l: (code: number | null) => void): unknown };

/** A browser connection's view of one side. */
type Conn = { send(m: ClientMessage): void; close(): void };

/** Distro names from `wsl.exe -l -q` (UTF-16LE; UTF-8 with WSL_UTF8=1). Docker and Rancher Desktop distros are no user side. */
export function parseDistros(out: Buffer) {
  const text = out.includes(0) ? out.toString("utf16le") : out.toString("utf8");
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^﻿/, "").trim())
    .filter((d) => d && !/^(docker-desktop|rancher-desktop)/.test(d));
}

/** What a row says when the Hub there cannot work with this one: which side is older decides the way out. */
export function mismatchMessage(label: string, m: NonNullable<SideInfo["mismatch"]>) {
  return m.remoteOlder ? `${label} runs Claude UI ${m.remote}, this is ${m.local}: they cannot work together. Update it there; it attaches by itself afterwards.` : `${label} runs Claude UI ${m.remote}, newer than this ${m.local}: they cannot work together. Update this Claude UI.`;
}

/** Appended to a failed Docker start that installed with npm: why the bundle was not used. */
const fallbackNote = (s: { id: string; fallback?: string }) => (s.fallback ? `\nclaude-ui used npm in the ${NOUN[kindOf(s.id) ?? "wsl"]} because ${s.fallback}.` : "");

/** A side started with the hub ("Start with Claude UI"): `key`: the claude-ui build it last ran; `update: false`: no automatic update. */
export type SavedSide = { id: string; key?: string; update?: false };
/** sides.json: `{sides: [...]}`, or a legacy array of IDs (entries without a key). Anything else reads as none. */
export function parseSaved(raw: unknown): SavedSide[] {
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { sides?: unknown }).sides) ? (raw as { sides: unknown[] }).sides : [];
  return rows.flatMap((r): SavedSide[] => {
    const o = typeof r === "string" ? { id: r } : (r as { id?: unknown; key?: unknown; update?: unknown } | null);
    if (typeof o?.id !== "string") return [];
    return [{ id: o.id, key: typeof (o as { key?: unknown }).key === "string" ? ((o as { key: string }).key) : undefined, ...((o as { update?: unknown }).update === false && { update: false as const }) }];
  });
}

/** The setup mode a start runs with: an automatic update (`bundleOnly`) without a usable bundle runs what is installed only (no npm). */
export const effectiveSetup = (setup: SideSetup, bundleOnly: boolean | undefined, hasBundle: boolean): SideSetup => (bundleOnly && !hasBundle ? "never" : setup);

/** A side the hub can start. */
export type SideTarget = { id: string; label: string };
export const wslSide = (distro: string) => sideTarget("wsl", distro);
export const dockerSide = (name: string) => sideTarget("docker", name);
const kindName = (id: string) => ({ docker: "Docker", ssh: "SSH", wsl: "WSL" })[kindOf(id) ?? "wsl"];
const isDocker = (id: string) => kindOf(id) === "docker";

/** Setup errors the side's start script reports as `CLAUDE_UI_SETUP <code> <detail>`. */
export function setupMessage(code: string, detail: string, side: string, kind: boolean | "host" = false) {
  const host = kind === "host";
  const docker = kind === true;
  switch (code) {
    case "npm_missing":
      return `npm is not installed on ${side}. Install Node.js with npm there (e.g. nvm install ${NODE_MIN_MAJOR}), then retry.`;
    case "home_not_writable":
      return `${side} has no writable home folder: claude-ui is installed in $HOME/.local/share/claude-ui. Make the home folder writable there, then retry.`;
    case "node_missing":
      return host ? `Node.js ${NODE_MIN} or newer is not installed on ${side}. Install it there (e.g. nvm install ${NODE_MIN_MAJOR}), then retry.` : docker ? `Node.js ${NODE_MIN} or newer is not installed in ${side}. Use an image with Node.js ${NODE_MIN_MAJOR}+ (e.g. node:${NODE_MIN_MAJOR}) or install it in the container, then retry.` : `Node.js ${NODE_MIN} or newer is not installed in ${side}. Install it there (e.g. nvm install ${NODE_MIN_MAJOR}), then retry.`;
    case "node_changed":
      return `The Node.js in ${side} changed while it started. Retry: claude-ui then brings its own Node.js.`;
    case "node_old":
      return docker ? `Node.js ${detail} in ${side} is too old: ${NODE_MIN} or newer is needed. Use an image with Node.js ${NODE_MIN_MAJOR}+ (e.g. node:${NODE_MIN_MAJOR}), then retry.` : `Node.js ${detail} in ${side} is too old: ${NODE_MIN} or newer is needed. Update it there (e.g. nvm install ${NODE_MIN_MAJOR}), then retry.`;
    case "build_tools_missing":
      return `${side} needs make, python3 and g++ to build the terminal support (node-pty). Install them there (Debian/Ubuntu: apt-get install -y make python3 g++; Alpine: apk add make python3 g++), then retry.`;
    case "no_daemon":
      return `No Claude UI runs in ${side} (its Grace period ran out). Open it again to start one; sessions resume from their transcripts.`;
    case "not_installed":
      return `claude-ui is not installed in ${side} yet. Install it first.`;
    case "unpack_tools_missing":
      return `${side} needs ${detail.trim() ? detail.trim().split(/\s+/).join(" and ") : "tar and gzip"} to unpack claude-ui. Install ${detail.trim().includes(" ") ? "them" : "it"} ${host ? "on the host" : `in the ${docker ? "container" : "distro"}`} (Debian or Ubuntu: apt-get install -y tar gzip), then retry.`;
    case "install_failed":
      return `Installing claude-ui in ${side} failed. Check its network and npm, then retry.${detail ? `\n${detail}` : ""}`;
    default:
      return `${side} could not start (${code}${detail ? ` ${detail}` : ""}).`;
  }
}

/**
 * Shell script run in the side: POSIX sh in a container (the image's environment; nvm sourced when present), bash -lic in a WSL
 * distro (nvm and PATH from .bashrc). Checks the Node.js of `engines.node`, then installs this claude-ui's package once per
 * `key` (version and build), so no registry or unpublished version matters. wsl: `source` is the Windows package folder (read
 * through /mnt; npm packs it); docker: `source` is the tarball's path in the container. Then runs it.
 */
/** The install sweep of a setup script: removes the other builds under `$root` (our own install root, never the Hub's `versions/`) except `$dir` and the build a running attach-started Hub records in `$root/.live`. */
/** The Daemon's build (install folder name `<version>-<mtime>`) is older than `hub`'s, or unknown (a Daemon of the previous build names none; unparsable names differ). */
export function isNewerBuild(hub: string, daemon: string | undefined): boolean {
  if (daemon === undefined) return true;
  const n = (b: string) => /^(\d+)\.(\d+)\.(\d+)(?:[^-]*)(?:-(\d+))?$/.exec(b)?.slice(1).map((x) => Number(x ?? 0));
  const [h, d] = [n(hub), n(daemon)];
  if (!h || !d) return hub !== daemon;
  for (let i = 0; i < 4; i++) if (h[i]! !== d[i]!) return h[i]! > d[i]!;
  return false;
}
export const SWEEP_LINE = '  live=$(cat "$root/.live" 2>/dev/null); for d in "$root"/* "$root"/.new-* "$root"/.old-*; do [ "$d" = "$dir" ] || [ "${d##*/}" = "${live##*/}" ] || rm -rf "$d"; done';
/** `runArgs`: what the installed cli runs at the end: the bridge to the Hub of that machine (`attachArgs`). */
export function setupScript(source: string, key: string, kind: "wsl" | "docker" | "ssh" = "wsl", mode: SideSetup = "needed", bundle?: SideBundle, runArgs = attachArgs(false)) {
  const docker = kind !== "wsl";
  const host = kind === "ssh";
  // never: only an installed build runs (else `not_installed`, the side stays off); force: installed again whatever is there.
  const never = mode === "never";
  if (docker && bundle && !never) return bundleScript(source, key, mode, bundle, host, runArgs);
  if (!docker && bundle?.host && !never) return wslBundleScript(key, mode, bundle, bundle.host, runArgs);
  const src = shq(source);
  return [
    "say() { printf 'CLAUDE_UI_SETUP %s\\n' \"$*\"; exit 3; }",
    ...(docker ? [NVM_LINE] : []),
    USABLE_NODE_FN,
    'root="$HOME/.local/share/claude-ui/side"',
    ...(host && !never ? [HOME_CHECK] : []),
    `dir="$root/${key.replace(/[^\w.-]/g, "_")}"`,
    'cli="$dir/node_modules/claude-code-ui/dist/cli.js"',
    // A reattach installs nothing: it bridges from this build's install when there is one, else from the one a running attach-started Hub records in `.live`.
    ...(runArgs === attachArgs(true) ? ['[ -f "$cli" ] || { live=$(cat "$root/.live" 2>/dev/null); [ -n "$live" ] && [ -f "$live/node_modules/claude-code-ui/dist/cli.js" ] || say no_daemon; dir="$live"; cli="$dir/node_modules/claude-code-ui/dist/cli.js"; }'] : []),
    // npm skips an optional dependency it could not fetch: without the SDK's Linux binary (any arch or libc) the side lists no
    // models (no auto mode) and runs no query. Such an install is installed again: into an empty temp folder next to the old
    // install (npm does not fetch a missing optional dependency into an existing node_modules), checked there (dist/cli.js and the
    // binary), then swapped in. On any failure the old install stays (disk: both exist while npm runs).
    sdkFn(host),
    // A bundle install of this build carries its own Node.js; running it needs none in the container or distro (force reinstalls with npm: it does).
    ...(mode !== "force" ? ['if [ -x "$dir/node/bin/node" ] && [ -f "$cli" ] && sdk "$dir"; then :; else'] : []),
    // The side runs on the real binary of the found node (`$n`), never on a shim.
    `  usable_node "" ${host ? "posix " : ""}|| { command -v node >/dev/null 2>&1 && say node_old "$(node -v 2>/dev/null)"; say node_missing; }`,
    ...(mode !== "force" ? ["fi"] : []),
    ...(docker && !never ? [`src=${src}`] : []),
    ...(never
      ? ['if [ ! -f "$cli" ] || ! sdk "$dir"; then say not_installed; fi']
      : [
    mode === "force" ? "if true; then" : 'if [ ! -f "$cli" ] || ! sdk "$dir"; then',
    docker
      ? `  [ -f "$src" ] || say install_failed "the claude-ui package was not copied in"`
      : `  src=$(wslpath -u ${src}) && [ -f "$src/dist/cli.js" ] || say install_failed "the Windows claude-ui package was not found"`,
    "  printf 'CLAUDE_UI_PHASE %s\\n' installing",
    ...(host ? ["  command -v npm >/dev/null 2>&1 || say npm_missing"] : []),
    // node-pty has no Linux prebuilds: npm install compiles it.
    "  { command -v make && command -v python3 && { command -v g++ || command -v c++; }; } >/dev/null 2>&1 || say build_tools_missing",
    // Dot names: the sweep of earlier versions below ("$root"/*) never matches them.
    '  new="$root/.new-$$"; old="$root/.old-$$"',
    '  rm -rf "$new"; mkdir -p "$new" || say install_failed',
    // node-gyp downloads the Node headers unless npm_config_nodedir names a folder with include/node: use the side's own headers, only
    // when they are the running node's version (else node-gyp downloads as before). A set npm_config_nodedir stays.
    "  nd=; if [ -z \"$npm_config_nodedir\" ]; then",
    '    nv=$(node -p process.versions.node 2>/dev/null)',
    '    for c in "$(dirname "$(dirname "$(node -p process.execPath 2>/dev/null)")")" /usr /usr/local; do',
    '      h="$c/include/node/node_version.h"; [ -f "$c/include/node/node.h" ] && [ -f "$h" ] || continue',
    '      hv=$(for k in MAJOR MINOR PATCH; do sed -n "s/^#define NODE_${k}_VERSION \\([0-9][0-9]*\\).*/\\1/p" "$h" | head -n 1; done | tr \'\\n\' . | sed \'s/\\.$//\')',
    '      [ -n "$nv" ] && [ "$hv" = "$nv" ] && { nd="$c"; break; }',
    "    done",
    "  fi",
    `  out=$({ [ -z "$nd" ] || export npm_config_nodedir="$nd"; npm install --prefix "$new" ${docker ? "" : "--install-links "}--omit=dev --no-save --no-fund --no-audit --loglevel=error "$src" 2>&1 >/dev/null; }) || { rm -rf "$new"; say install_failed "$(printf '%s' "$out" | tail -n 3 | tr '\\n' ' ')"; }`,
    '  [ -f "$new/node_modules/claude-code-ui/dist/cli.js" ] || { rm -rf "$new"; say install_failed "the package has no dist/cli.js"; }',
    '  sdk "$new" || { rm -rf "$new"; say install_failed "npm did not install the Claude Agent SDK binary for Linux (an optional dependency)"; }',
    // The new install must run (node exits non-zero on a missing or unloadable dependency) before it replaces the old one.
    '  node "$new/node_modules/claude-code-ui/dist/cli.js" --version >/dev/null 2>&1 || { rm -rf "$new"; say install_failed "the new install does not start"; }',
    // Swap: mv onto an existing folder would move into it, so the old one moves aside first (put back if the new one cannot move in).
    '  if [ -e "$dir" ]; then mv "$dir" "$old" || { rm -rf "$new"; say install_failed "the old install could not be moved aside"; }; fi',
    '  mv "$new" "$dir" || { rm -rf "$dir" "$new"; [ -e "$old" ] && mv "$old" "$dir"; say install_failed "the new install could not be moved in"; }',
    '  rm -rf "$old"',
    // Earlier versions and builds, leftovers of killed runs.
    // A running attach-started Hub (ADR 0009) records its install folder in "$root/.live": that folder stays while it runs.
    SWEEP_LINE,
    "fi",
    ]),
    ...(docker && !never ? ['rm -f "$src" 2>/dev/null'] : []),
    ...(docker ? runDocker(runArgs) : runWsl(runArgs)),
  ].join("\n");
}

/** A Docker or SSH side's bundle (side-bundle.ts): its target and the names inside it. Darwin targets: SSH hosts only. */
export type SideBundle = {
  target: BundleTarget;
  /** Absent: the target's own Node.js runs the side (nothing of Node.js is unpacked). */
  nodeDir?: string;
  claudePackage: string;
  /** WSL: no tar is sent; the distro reads the host's cached parts and `dist/side` through /mnt (Windows paths). `partsId`: what the parts are (see wslBundleScript). */
  host?: { partsDir: string; sideDir: string; version: string; partsId: string };
};

/** `v` as one single-quoted POSIX shell word (a quote inside becomes `'\''`): paths with an apostrophe or a space stay intact. */
export const shq = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
/** `sdk <dir>`: the install has the Agent SDK's native binary package. A host may be macOS or BSD (npm install): any platform's, else Linux's. */
const sdkFn = (host: boolean) => `sdk() { for b in "$1"/node_modules/@anthropic-ai/claude-agent-sdk-${host ? "*-*" : "linux-*"}; do [ -d "$b" ] && return 0; done; return 1; }`;
/** An SSH host's install folder must be creatable: the one message when the home folder is read-only or missing. */
const HOME_CHECK = 'mkdir -p "$root" 2>/dev/null && [ -w "$root" ] || say home_not_writable';
/** Roots, then the side runs on its own Node.js when the install carries one (a bundle install), else on the container's. */
/** The cli arguments of a Side's run: the bridge between the stdio of the launching process and the attach socket of the Hub there; `--start` starts a Hub when none runs (a launch; a reattach never does). */
export const attachArgs = (attachOnly: boolean) => (attachOnly ? "side --attach" : "side --attach --start");
const runDocker = (args: string) => [
  '[ -n "$CLAUDE_UI_ROOTS" ] || case "$PWD" in /|"$HOME"|"$HOME"/*) export CLAUDE_UI_ROOTS="$HOME" ;; *) export CLAUDE_UI_ROOTS="$HOME:$PWD" ;; esac',
  "printf 'CLAUDE_UI_PHASE %s\\n' starting",
  `if [ -x "$dir/node/bin/node" ]; then exec "$dir/node/bin/node" "$cli" ${args}; fi`,
  `exec "\${n:-node}" "$cli" ${args}`,
];

/** WSL: the bridge runs on its own Node.js when the install carries one (a bundle install), else on the distro's. */
const runWsl = (args: string) => ["printf 'CLAUDE_UI_PHASE %s\\n' starting", `if [ -x "$dir/node/bin/node" ]; then exec "$dir/node/bin/node" "$cli" ${args}; fi`, `exec "\${n:-node}" "$cli" ${args}`];

/** The unpack of the four parts found in `parts` (a folder: the unpacked Docker tar, or the host cache read by a WSL distro) into `$new`. */
function unpackLines(parts: string, withNode: boolean) {
  return [
    `  mkdir -p ${withNode ? '"$new/node/bin" ' : ""}"$new/node_modules/@anthropic-ai" "$new/b/pty" "$new/b/claude" "$new/b/sdk" || fail "no folder could be made in $root"`,
    ...(withNode ? [`  tar -xzf "${parts}/node.tar.gz" -C "$new/b" "$nd/bin/node" "$nd/LICENSE" 2>/dev/null && mv "$new/b/$nd/bin/node" "$new/node/bin/node" && mv "$new/b/$nd/LICENSE" "$new/node/LICENSE" || fail "Node.js could not be unpacked"`] : []),
    `  tar -xzf "${parts}/node-pty.tgz" -C "$new/b/pty" 2>/dev/null && mv "$new/b/pty/package" "$new/node_modules/node-pty" || fail "node-pty could not be unpacked"`,
    // Only this target's prebuild stays (the package also carries the other platforms' builds).
    '  for p in "$new/node_modules/node-pty/prebuilds"/*; do [ "${p##*/}" = "$tg" ] || rm -rf "$p"; done',
    `  tar -xzf "${parts}/claude.tgz" -C "$new/b/claude" 2>/dev/null && mv "$new/b/claude/package" "$new/node_modules/@anthropic-ai/$cp" || fail "Claude Code could not be unpacked"`,
    `  tar -xzf "${parts}/sdk.tgz" -C "$new/b/sdk" 2>/dev/null && mv "$new/b/sdk/package" "$new/node_modules/@anthropic-ai/claude-agent-sdk" || fail "the Claude Agent SDK could not be unpacked"`,
  ];
}

/** The common end of a bundle install: complete? starts on its own Node.js? then swap it in and sweep the other installs. `before`: lines run on `$new` first. */
function finishLines(found: boolean, before: string[] = []) {
  return [
    '  [ -f "$new/node_modules/claude-code-ui/dist/cli.js" ] && [ -f "$new/node_modules/@anthropic-ai/claude-agent-sdk/package.json" ] && sdk "$new" || fail "the bundle is incomplete"',
    ...before,
    // The new install must run on its Node.js `$nb` (a missing library or a node-pty that does not load shows here) before it replaces the old one.
    // It must print a version, not only exit 0. A found Node.js that fails here is not the end: the hub starts again with its own (`node_unusable`).
    `  ver "$nb" "$new/node_modules/claude-code-ui/dist/cli.js" || { e=$("$nb" "$new/node_modules/claude-code-ui/dist/cli.js" --version 2>&1 | tail -n 2 | tr '\\n' ' '); ${found ? 'rm -rf "$new"; rm -f "$src"; say node_unusable "$e"' : 'fail "the new install does not start: $e"'}; }`,
    '  if [ -e "$dir" ]; then mv "$dir" "$old" || fail "the old install could not be moved aside"; fi',
    '  mv "$new" "$dir" || { rm -rf "$dir" "$new"; [ -e "$old" ] && mv "$old" "$dir"; say install_failed "the new install could not be moved in"; }',
    '  rm -rf "$old"',
    // A running attach-started Hub (ADR 0009) records its install folder in "$root/.live": that folder stays while it runs.
    SWEEP_LINE,
  ];
}

/** The node of a bundle install: found (`$n`, set by usable_node in the target) or the bundle's own. The arch is process.arch's name of the target; a darwin target takes a macOS Node.js (`posix`). */
const foundNodeLines = (b: SideBundle, docker: boolean) => (b.nodeDir ? [] : [...(docker ? [NVM_LINE] : []), USABLE_NODE_FN, `usable_node ${shq(archOf(b.target))}${isDarwin(b.target) ? " posix" : ""}`]);
/** `sdk <dir>`: the install has the Agent SDK's native binary package of the bundle's platform. */
const bundleSdkFn = (b: SideBundle) => `sdk() { for b in "$1"/node_modules/@anthropic-ai/claude-agent-sdk-${isDarwin(b.target) ? "darwin" : "linux"}-*; do [ -d "$b" ] && return 0; done; return 1; }`;
/** Keeps an install that has a Node.js of its own (also when the target has one now) or, in found mode, runs on the found one; else installs. */
const keepCondition = (b: SideBundle) => `if [ ! -f "$cli" ] || ! sdk "$dir" || ${b.nodeDir ? '[ ! -x "$dir/node/bin/node" ]' : '{ [ ! -x "$dir/node/bin/node" ] && [ -z "$n" ]; }'}; then`;

/**
 * Docker setup from the host-assembled bundle (`source`: the bundle tar in the container): needs sh, tar and gzip, no Node.js, npm,
 * network or build tools. Unpacks into a temp folder next to the old install (Node.js binary and license, node-pty with only this
 * target's prebuild, the Claude Code binary package, the Agent SDK package, the side JS), checks that it starts on its own Node.js, then swaps it in like
 * the npm install. An install of this build that carries its Node.js is kept (needed); force unpacks again.
 */
function bundleScript(source: string, key: string, mode: SideSetup, b: SideBundle, host = false, runArgs = attachArgs(false)) {
  const q = shq;
  return [
    "say() { printf 'CLAUDE_UI_SETUP %s\\n' \"$*\"; exit 3; }",
    'root="$HOME/.local/share/claude-ui/side"',
    ...(host && mode !== "never" ? [HOME_CHECK] : []),
    `dir="$root/${key.replace(/[^\w.-]/g, "_")}"`,
    'cli="$dir/node_modules/claude-code-ui/dist/cli.js"',
    `src=${q(source)}; ${b.nodeDir ? `nd=${q(b.nodeDir)}; ` : ""}cp=${q(b.claudePackage)}; tg=${q(b.target)}`,
    bundleSdkFn(b),
    VER_FN,
    ...foundNodeLines(b, true),
    mode === "force" ? "if true; then" : keepCondition(b),
    ...(b.nodeDir ? [] : ['  [ -n "$n" ] || { rm -f "$src"; say node_changed; }']),
    '  [ -f "$src" ] || say install_failed "the claude-ui bundle was not copied in"',
    "  printf 'CLAUDE_UI_PHASE %s\\n' installing",
    "  { command -v tar && command -v gzip; } >/dev/null 2>&1 || { rm -f \"$src\"; say unpack_tools_missing \"$(for t in tar gzip; do command -v $t >/dev/null 2>&1 || printf '%s ' $t; done)\"; }",
    '  new="$root/.new-$$"; old="$root/.old-$$"',
    b.nodeDir ? '  nb="$new/node/bin/node"' : '  nb="$n"',
    '  fail() { rm -rf "$new"; rm -f "$src"; say install_failed "$1"; }',
    '  rm -rf "$new"; mkdir -p "$new/b" || fail "no folder could be made in $root"',
    '  tar -xf "$src" -C "$new/b" 2>/dev/null || fail "the bundle could not be unpacked (is the disk full?)"',
    '  rm -f "$src"',
    ...unpackLines('$new/b', !!b.nodeDir),
    '  mv "$new/b/app" "$new/node_modules/claude-code-ui" || fail "the claude-ui files could not be unpacked"',
    '  rm -rf "$new/b"',
    ...finishLines(!b.nodeDir),
    "fi",
    'rm -f "$src" 2>/dev/null',
    ...runDocker(runArgs),
  ].join("\n");
}

/**
 * WSL setup from the same verified parts (the host's cache, read through /mnt: no tar is sent, nothing is copied to a temp file,
 * the host's files are never removed): needs bash, tar and gzip, no Node.js, npm, network or build tools. `parts.id` in the install
 * names the parts it was made from: when another install under `$root` has the same id and a working Node.js, its `node/` and
 * `node_modules/` (all but claude-ui) are hard-linked (cp -al) instead of unpacked, so a rebuild with the same parts takes seconds.
 * Then the side JS (`dist/side`) is copied in like assembleBundle does, started on its own Node.js and swapped in.
 */
function wslBundleScript(key: string, mode: SideSetup, b: SideBundle, h: NonNullable<SideBundle["host"]>, runArgs: string) {
  const q = shq;
  const pkg = JSON.stringify({ name: "claude-code-ui", version: h.version, type: "module" });
  return [
    "say() { printf 'CLAUDE_UI_SETUP %s\\n' \"$*\"; exit 3; }",
    'root="$HOME/.local/share/claude-ui/side"',
    `dir="$root/${key.replace(/[^\w.-]/g, "_")}"`,
    'cli="$dir/node_modules/claude-code-ui/dist/cli.js"',
    `${b.nodeDir ? `nd=${q(b.nodeDir)}; ` : ""}cp=${q(b.claudePackage)}; tg=${q(b.target)}; id=${q(h.partsId)}`,
    bundleSdkFn(b),
    VER_FN,
    // Another install made from the same parts, hard-linked into $new (any failure: the caller unpacks the parts). The hard links
    // assume installs are immutable: nothing writes in place inside node/ or node_modules/ after the swap (a new build is a new
    // folder), so a file shared by two installs never changes under one of them. The candidate must be complete and run.
    `reuse() { for d in "$root"/*; do [ -d "$d" ] ${mode === "force" ? '&& [ "$d" != "$dir" ] ' : ""}&& [ "$(cat "$d/parts.id" 2>/dev/null)" = "$id" ] && [ -f "$d/node_modules/claude-code-ui/dist/cli.js" ] && [ -f "$d/node_modules/@anthropic-ai/claude-agent-sdk/package.json" ] && sdk "$d" && ${b.nodeDir ? '[ -x "$d/node/bin/node" ] && "$d/node/bin/node" --version >/dev/null 2>&1' : '[ ! -e "$d/node" ]'} || continue; mkdir -p "$new/node_modules" && ${b.nodeDir ? 'cp -al "$d/node" "$new/node" && ' : ""}for m in "$d"/node_modules/* "$d"/node_modules/.[!.]*; do [ -e "$m" ] || continue; [ "\${m##*/}" = claude-code-ui ] || cp -al "$m" "$new/node_modules/" || return 1; done && return 0; return 1; done; return 1; }`,
    ...foundNodeLines(b, false),
    mode === "force" ? "if true; then" : keepCondition(b),
    ...(b.nodeDir ? [] : ['  [ -n "$n" ] || say node_changed']),
    `  pd=$(wslpath -u ${q(h.partsDir)} 2>/dev/null) || say install_failed "the verified claude-ui parts were not found from the distro"`,
    `  sd=$(wslpath -u ${q(h.sideDir)} 2>/dev/null) && [ -f "$sd/cli.js" ] || say install_failed "the claude-ui side files were not found from the distro"`,
    "  printf 'CLAUDE_UI_PHASE %s\\n' installing",
    "  { command -v tar && command -v gzip; } >/dev/null 2>&1 || say unpack_tools_missing \"$(for t in tar gzip; do command -v $t >/dev/null 2>&1 || printf '%s ' $t; done)\"",
    '  new="$root/.new-$$"; old="$root/.old-$$"',
    b.nodeDir ? '  nb="$new/node/bin/node"' : '  nb="$n"',
    '  fail() { rm -rf "$new"; say install_failed "$1"; }',
    '  rm -rf "$new"; mkdir -p "$new/b" || fail "no folder could be made in $root"',
    // The app: the side JS, its licenses and the plugins folder (dist/side without side.json), then package.json.
    `  app() { mkdir -p "$new/node_modules/claude-code-ui/dist" || return 1; for f in "$sd"/*.js "$sd/THIRD_PARTY_LICENSES.txt"; do [ -f "$f" ] && { cp "$f" "$new/node_modules/claude-code-ui/dist/" || return 1; }; done; { [ ! -d "$sd/plugins" ] || cp -R "$sd/plugins" "$new/node_modules/claude-code-ui/dist/"; } || return 1; printf '%s' ${shq(pkg)} > "$new/node_modules/claude-code-ui/package.json"; }`,
    // A reused install must start before it is trusted; if not, it is dropped and the parts are unpacked (once).
    '  reused=; if reuse && app && [ -f "$new/node_modules/claude-code-ui/dist/cli.js" ] && sdk "$new" && ver "$nb" "$new/node_modules/claude-code-ui/dist/cli.js"; then reused=1; rm -rf "$new/b"; fi',
    '  if [ -z "$reused" ]; then',
    '  rm -rf "$new"; mkdir -p "$new/b" || fail "no folder could be made in $root"',
    '  [ -f "$pd/node-pty.tgz" ] || fail "the verified claude-ui parts were not found from the distro"',
    ...unpackLines("$pd", !!b.nodeDir),
    '  rm -rf "$new/b"',
    '  app || fail "the claude-ui files could not be copied"',
    "  fi",
    ...finishLines(!b.nodeDir, ['  printf \'%s\\n\' "$id" > "$new/parts.id" || fail "the new install could not be written"']),
    "fi",
    ...runWsl(runArgs),
  ].join("\n");
}

/** Whether this claude-ui has the build a side installs: dist/cli.js (a Docker side also serves dist/web/index.html). */
export const hasBuild = (pkgDir: string, docker: boolean) => existsSync(join(pkgDir, "dist", "cli.js")) && (!docker || existsSync(join(pkgDir, "dist", "web", "index.html")));

/**
 * Read-only script for `side.check`, run where the setup script runs (same shell, same nvm): prints `CLAUDE_UI_CHECK <k>=<v>` lines
 * (node, make, python3, cxx, package [wsl], writable [docker], then installed and installedKey). It never installs,
 * writes, copies, starts the side, reads a file's contents (but `daemon.json`: port, pid, version, socket path, schema, exec; no token) or prints an environment variable's value: HOME, PATH and NVM_DIR only
 * name places (a writable home folder is reported as the text $HOME).
 */
export function checkScript(key: string, kind: "wsl" | "docker" | "ssh", source = "") {
  const docker = kind !== "wsl";
  const host = kind === "ssh";
  const probe = host ? TARGET_PROBE_LINES_POSIX : TARGET_PROBE_LINES;
  return [
    "emit() { printf 'CLAUDE_UI_CHECK %s=%s\\n' \"$1\" \"$2\"; }",
    ...(docker ? [NVM_LINE] : []),
    "if command -v node >/dev/null 2>&1; then emit node \"$(node -p 'process.versions.node' 2>/dev/null || echo none)\"; else emit node none; fi",
    "command -v make >/dev/null 2>&1 && emit make 1 || emit make 0",
    "command -v python3 >/dev/null 2>&1 && emit python3 1 || emit python3 0",
    "{ command -v g++ || command -v c++; } >/dev/null 2>&1 && emit cxx 1 || emit cxx 0",
    ...(docker
      ? [
          `w=; wr() { [ -d "$1" ] && [ -w "$1" ] && w="$w\${w:+,}$2"; }; wr /tmp /tmp; wr /dev/shm /dev/shm; wr "$HOME" '$HOME'; emit writable "$w"`,
          // The bundle's target (arch, libc, libstdc++) and the other items of "What this container needs".
          ...probe.slice(1),
          "for t in tar gzip git npm; do command -v $t >/dev/null 2>&1 && emit $t 1 || emit $t 0; done",
        ]
      : [
          `src=$(wslpath -u ${shq(source)} 2>/dev/null) && [ -f "$src/dist/cli.js" ] && emit package 1 || emit package 0`,
          // Same facts as a container: the bundle needs a covered target, tar and gzip.
          ...probe.slice(1),
          "for t in tar gzip git npm; do command -v $t >/dev/null 2>&1 && emit $t 1 || emit $t 0; done",
        ]),
    'root="$HOME/.local/share/claude-ui/side"',
    `dir="$root/${key.replace(/[^\w.-]/g, "_")}"`,
    '[ -x "$dir/node/bin/node" ] && emit bundled 1 || emit bundled 0',
    sdkFn(host),
    // Same test as the setup script: a build without the SDK's native binary is not installed.
    'if [ -f "$dir/node_modules/claude-code-ui/dist/cli.js" ] && sdk "$dir"; then emit installed current',
    'else o=; for d in "$root"/*; do [ -d "$d" ] && [ "$d" != "$dir" ] && o="${d##*/}" && break; done',
    '  if [ -n "$o" ]; then emit installed other; emit installedKey "$o"',
    '  elif [ -d "$dir" ]; then emit installed other; emit installedKey "${dir##*/}"',
    "  else emit installed none; fi",
    "fi",
    // A live Hub there (GH-619): the one file this script reads, daemon.json.
    HUB_PROBE,
    // An SSH host may run anything: the probe of its OS tells a Windows host (not supported) from a POSIX one.
    ...(host ? ['emit os "$(uname -s 2>/dev/null)"'] : []),
  ].join("\n");
}

type Checked = {
  node?: string;
  /** A Node.js in range that the side can run on (the one rule of usable_node). */
  foundNode?: boolean;
  make: boolean;
  python3: boolean;
  cxx: boolean;
  /** WSL: the Windows package is readable from the distro. */
  packageVisible?: boolean;
  /** Docker: writable folders. */
  writable?: string[];
  installed: "current" | "other" | "none";
  installedKey?: string;
  /** Docker: the container's target, tools and whether this build's install carries its own Node.js. */
  target?: ContainerTarget;
  tools?: { tar: boolean; gzip: boolean; npm: boolean; git: boolean; cxxRuntime: boolean };
  bundled?: boolean;
  /** A live Hub there that a start bridges through (GH-619). */
  hub?: { version: string };
};

/** The `CLAUDE_UI_CHECK` lines of a check script's output (other lines are shell start-up noise); undefined when the script did not get to its last line. */
export function parseCheck(out: string): Checked | undefined {
  const kv = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^CLAUDE_UI_CHECK ([a-zA-Z0-9]+)=(.*)$/.exec(line.trim());
    if (m) kv.set(m[1]!, m[2]!.trim());
  }
  const inst = kv.get("installed");
  if (inst !== "current" && inst !== "other" && inst !== "none") return undefined;
  const node = kv.get("node");
  const flag = (k: string) => kv.get(k) === "1";
  const hub = parseHub(out);
  return {
    ...(node && node !== "none" && { node }),
    ...(kv.has("foundnode") && { foundNode: flag("foundnode") }),
    make: flag("make"),
    python3: flag("python3"),
    cxx: flag("cxx"),
    ...(kv.has("package") && { packageVisible: flag("package") }),
    ...(kv.has("writable") && { writable: kv.get("writable")!.split(",").filter(Boolean) }),
    installed: inst,
    ...(kv.get("installedKey") && { installedKey: kv.get("installedKey") }),
    ...(kv.has("arch") && { target: parseTarget(out), tools: { tar: flag("tar"), gzip: flag("gzip"), npm: flag("npm"), git: flag("git"), cxxRuntime: flag("cxxrt") } }),
    ...(kv.has("bundled") && { bundled: flag("bundled") }),
    ...(hub && { hub: { version: hub.version } }),
  };
}

/** The user's next step for a blocked check, in plain words (same source as `setupMessage`). `side`: the label; `detail`: a version, a name or a short reason. */
export function checkMessage(reason: SideCheckReason, side: string, o: { docker?: boolean; detail?: string; name?: string; noun?: string } = {}) {
  const d = o.detail ?? "";
  switch (reason) {
    case "gone":
      return `${side} no longer exists. Pick another container.`;
    case "not_running":
      return `${side} is not running. Start it${o.name ? ` (docker start ${o.name})` : ""}, then check again.`;
    case "unreachable":
      return `${side} could not be reached${d ? `: ${d}` : ""}. Make sure it is available, then check again.`;
    case "no_build":
      return "This version of Claude UI has no complete build yet. Wait for a running build to finish, or run npm start, then check again.";
    case "package_unreadable":
      return `${side} cannot read the claude-ui files on Windows. Wait for a running build to finish, then check again.`;
    case "node_missing":
      return o.docker ? `Node.js is not installed in ${side}. Use an image with Node.js ${NODE_MIN} or newer (for example node:${NODE_MIN_MAJOR}), or install it in the container. Then check again.` : `Node.js is not installed in ${side}. Install version ${NODE_MIN} or newer there (for example nvm install ${NODE_MIN_MAJOR}). Then check again.`;
    case "node_old":
      return o.docker ? `Node.js ${d} in ${side} is too old. Version ${NODE_MIN} or newer is needed. Use an image with Node.js ${NODE_MIN} or newer (for example node:${NODE_MIN_MAJOR}). Then check again.` : `Node.js ${d} in ${side} is too old. Version ${NODE_MIN} or newer is needed. Update it there (for example nvm install ${NODE_MIN_MAJOR}). Then check again.`;
    case "build_tools_missing":
      return `${side} needs ${d || "make, python3 and g++"} to install the terminal support. Install ${d ? "it" : "them"} there (Debian or Ubuntu: apt-get install -y make python3 g++; Alpine: apk add make python3 g++). Then check again.`;
    case "unpack_tools_missing":
      return `${side} needs ${d || "tar and gzip"} to unpack claude-ui. Install ${d.includes(" and ") || !d ? "them" : "it"} in the ${o.noun ?? (o.docker ? "container" : "distro")} (Debian or Ubuntu: apt-get install -y tar gzip). Then check again.`;
    case "npm_missing":
      return `npm is not installed on ${side}. Install Node.js with npm there (for example nvm install ${NODE_MIN_MAJOR}). Then check again.`;
    case "windows_host":
      return `${side}: Windows SSH hosts are not supported yet.`;
    case "no_writable_path":
      if (o.noun === "host") return `${side} has no writable home folder: claude-ui is installed in $HOME/.local/share/claude-ui (a writable /tmp does not help). Make the home folder writable there, then check again.`;
      return `${side} has no folder claude-ui can be put in: /tmp, /dev/shm and the home folder are read-only. Start the container with a writable /tmp (docker run --tmpfs /tmp), then check again.`;
    case "check_failed":
      return `The check of ${side} did not finish${d ? `: ${d}` : ""}. Check again.`;
  }
}

/**
 * The verdict for a side that runs: first hard blocks (no build, Node.js, and only when an install is needed: no writable folder,
 * build tools, the package unreadable), then an installed side, then install or update. `cpUsable` (Docker): whether `docker cp` can write; with a writable folder one of the two copies the package in.
 */
export function verdictOf(o: { key: string; label: string; kind: "wsl" | "docker" | "ssh"; noun?: string; name?: string; build: boolean; checked: Checked; cpUsable?: boolean; install?: { method: "bundle" | "npm"; reason?: string }; network?: boolean }): SideCheck {
  const { checked: c, key, label } = o;
  const docker = o.kind === "docker";
  const bundleInstall = o.install?.method === "bundle";
  const nodeOk = c.node ? !!c.foundNode : undefined;
  const facts: SideCheckFacts = {
    reachable: true,
    ...(docker && { running: true }),
    ...(c.node && { node: c.node, nodeOk }),
    buildTools: { make: c.make, python3: c.python3, cxx: c.cxx },
    installed: c.installed,
    ...(c.installedKey && { installedKey: c.installedKey }),
    ...(c.writable && { writable: c.writable }),
    ...(c.target && { target: { arch: c.target.arch, libc: c.target.libc, ...(c.target.glibc && { glibc: c.target.glibc }), ...(c.target.os && { os: c.target.os }) } }),
    ...(o.install && { install: o.install }),
    ...(c.tools && { tools: c.tools }),
    ...(o.network !== undefined && { network: o.network }),
    ...(c.bundled !== undefined && { bundled: c.bundled }),
    ...(c.hub && { hub: c.hub }),
  };
  // A bridge through the Hub there needs no build, Node.js or build tools of ours.
  if (c.hub) return { verdict: "installed", key, facts };
  // A Node.js or build-tools block on the npm path says why the bundle is not used.
  const why = o.install?.method === "npm" && o.install.reason ? ` (claude-ui installs with npm here: ${o.install.reason}.)` : "";
  const blocked = (reason: SideCheckReason, detail?: string): SideCheck => ({ verdict: "blocked", reason, message: checkMessage(reason, label, { docker, detail, name: o.name, noun: o.noun }) + (reason === "node_missing" || reason === "node_old" || reason === "build_tools_missing" ? why : ""), key, facts });
  const needsInstall = c.installed !== "current";
  // The container's Node.js matters only when the side runs on it: not for a bundle install, nor for an installed build that carries its own.
  // An installed build on a bundle target is not blocked when its Node.js is gone: the start installs the pinned one.
  const ownNode = bundleInstall || (!needsInstall && !!c.bundled);
  if (!o.build) return blocked("no_build");
  if (!ownNode && !c.node) return blocked("node_missing");
  if (!ownNode && !nodeOk) return blocked("node_old", c.node);
  if (needsInstall) {
    if (((docker && o.cpUsable === false) && c.writable && c.writable.length === 0) || (o.kind === "ssh" && c.writable && !c.writable.includes("$HOME"))) return blocked("no_writable_path");
    if (bundleInstall) {
      const gone = [c.tools && !c.tools.tar && "tar", c.tools && !c.tools.gzip && "gzip"].filter(Boolean) as string[];
      if (gone.length) return blocked("unpack_tools_missing", gone.join(" and "));
    } else {
      if (o.kind === "ssh" && c.tools && !c.tools.npm) return blocked("npm_missing");
      const missing = [!c.make && "make", !c.python3 && "python3", !c.cxx && "g++"].filter(Boolean) as string[];
      if (missing.length) return blocked("build_tools_missing", missing.join(", "));
    }
    if (!docker && c.packageVisible === false) return blocked("package_unreadable");
  }
  if (c.installed === "current") return { verdict: "installed", key, facts };
  const verdict = c.installed === "other" ? "update" : "install";
  return { verdict, message: verdict === "update" ? `${label} has an older claude-ui. Update it to use it with this one.` : `claude-ui is not installed in ${label}. Install it to use it.`, key, facts };
}

/** A blocked verdict for a side that could not be asked (no answer, gone, not running). */
export const blockedCheck = (key: string, label: string, reason: SideCheckReason, o: { docker?: boolean; detail?: string; name?: string; noun?: string; reachable?: boolean; running?: boolean } = {}): SideCheck => ({
  verdict: "blocked",
  reason,
  message: checkMessage(reason, label, o),
  key,
  facts: { reachable: o.reachable ?? false, ...(o.running !== undefined && { running: o.running }), installed: "none" },
});

/** WSL: runs the check script in the distro (`wsl.exe` boots a stopped distro, nothing else changes). */
export async function checkWslSide(o: { distro: string; pkgDir: string; key: string; exec: Exec; timeoutMs?: number; bundle?: BundleSource }): Promise<SideCheck> {
  const label = wslSide(o.distro).label;
  const r = await o.exec("wsl.exe", wslArgs(o.distro, checkScript(o.key, "wsl", o.pkgDir)), o.timeoutMs ?? 30_000);
  const checked = parseCheck(r.stdout);
  if (!checked) {
    const err = r.stderr.replace(/\0/g, "").trim().split(/\r?\n/).slice(-2).join(" ").trim();
    return blockedCheck(o.key, label, r.code === null ? "unreachable" : "check_failed", { detail: r.code === null ? err || "no answer in time" : err || `exit code ${r.code}` });
  }
  // The install method follows the distro's target and whether this build has dist/side (the bundle's JS), like a container's.
  const m = installMethodOf(checked.target, !!sideBuild(o.pkgDir), "distro");
  return verdictOf({ key: o.key, label, kind: "wsl", build: hasBuild(o.pkgDir, false), checked, install: m.method === "bundle" ? { method: "bundle", ...(o.bundle && { parts: bundleParts(o.bundle, m, sideBuild(o.pkgDir)!.sdkVersion) }) } : m });
}

/** Arguments for wsl.exe: the script travels base64-encoded (no quotes or newlines in the Windows command line) and is sourced. */
export const wslArgs = (distro: string, script: string) => ["-d", distro, "--exec", "bash", "-lic", `. <(echo ${Buffer.from(script).toString("base64")} | base64 -d)`];

/** Arguments for docker.exe: the script is one argv item for `sh -c` (no shell on the host; the image's environment, not a login shell). */
export const dockerExecArgs = (name: string, script: string) => ["exec", "-i", name, "sh", "-c", script];

/** `onPush` of the hub: a side's push goes to the user's browsers or desktop; a failure is logged, never an unhandled rejection. */
export const forwardSidePush = (push: Pick<Push, "send">) => (p: PushPayload) => void push.send(p).catch((e) => console.error("push from a side failed:", (e as Error).message));

/**
 * Calls `onLine` for each complete line of `stream`. A line longer than `max` characters is dropped (`onTooLong` once, with its
 * length so far when the cap was hit): it is never buffered beyond `max`, the next line is read normally.
 */
function lines(stream: Readable, onLine: (line: string) => void, max = Infinity, onTooLong?: () => void) {
  let rest = "";
  let skipping = false;
  stream.setEncoding("utf8");
  stream.on("data", (d: string) => {
    const parts = d.split("\n");
    const last = parts.pop()!;
    for (const [i, part] of parts.entries()) {
      const line = i === 0 ? rest + part : part;
      rest = "";
      if (skipping) skipping = false;
      else if (line.length > max) onTooLong?.();
      else onLine(line);
    }
    if (skipping) return;
    rest = parts.length ? last : rest + last;
    if (rest.length > max) (skipping = true), (rest = ""), onTooLong?.();
  });
}

type GitCall = { ok: (o: GitRunOutput) => void; fail: (e: Error) => void; timer: NodeJS.Timeout };
type Side = SideInfo & { /** GH-523: the side has a session running or waiting for the user (its `running` frame). */ running?: boolean; proc?: SideProcess; starting?: Promise<void>; conns: Map<number, (m: ServerMessage) => void>; gits: Map<number, GitCall>; killTree?: boolean; /** `reconnecting`: when the pipe dropped, and the attach tries since. */ lost?: { at: number; tries: number }; /** `updateRemote` runs: a mismatch or an ended pipe is not final, the Hub there is replaced and this Hub attaches again. */ updatingRemote?: boolean; /** Counts the ready frames of this Side (an update waits for the next one). */ gen?: number; /** The remote Hub was started by an attach (its `ready` frame): only such a Hub gets this Hub's settings and its Grace period. */ startedBy?: "attach"; beat?: ReturnType<typeof setInterval> };

let nextGit = 0;


/** Longest wait for one side's list when the hub looks up an unlisted session ID (GH-328). */
export const LOOKUP_TIMEOUT_MS = 5_000;

/** A path a side may claim as a cwd: absolute, normalized, no trailing slash (GH-320: other spellings slip past prefix checks). */
const canonical = (p: string) => p.startsWith("/") && !p.includes("\0") && posix.normalize(p) === p && (p === "/" || !p.endsWith("/"));
/** `p` is `dir` or inside it (POSIX). */
const within = (p: string, dir: string) => p === dir || p.startsWith(dir.endsWith("/") ? dir : dir + "/");

/**
 * The WSL and Docker sides of a daemon. `spawn` starts a side process for a side ID; `saved`/`save`: the sides started before
 * (they start again with the daemon, so their projects are back after a restart). `onChange`: a side's state changed.
 */
export function createSides(opts: {
  /** Static sides (WSL distros). */
  targets: SideTarget[];
  /** `install`: a Docker start says how it installs: the bundle, or npm in the container and why (`fallback`). */
  spawn: (id: string, o: { setup: SideSetup; /** Attach to the Hub that runs there only; never install or start one. */ attach?: boolean; /** Run `claude-ui update` there instead of the bridge. */ run?: "update"; phase: (p: SidePhase) => void; /** The Node.js found there did not start claude-ui: use the pinned one. */ pinned?: boolean; /** Install from the bundle only: when it is not usable the side runs what is installed (setup never), no npm. */ bundleOnly?: boolean; install?: (i: { bundle: true } | { fallback: string }) => void }) => SideProcess | Promise<SideProcess>;
  /** Writes an SSH host to the ssh config from an `ssh ...` command (`ssh.add`): resolves with the alias; throws the reason. Absent: no ssh on this machine. */
  addSshHost?: (command: string, alias?: string) => string;
  /** Read-only look at a side that is not running (`side.check`); this claude-ui's build key is `key`. */
  check?: (id: string) => Promise<SideCheck>;
  key?: () => string;
  /** Longest a check may take (default 30 s: a stopped WSL distro boots). */
  checkMs?: number;
  /** Label of this daemon's own side (default "Windows"). */
  localLabel?: string;
  /** Dynamic sides (Docker containers), called by refresh(); never rejects (returns [] on failure). */
  discover?: () => Promise<SideTarget[]>;
  /** A kind's own wording for a Side process that ended before or after ready (SSH: why the login or host failed); undefined: the generic message. */
  exitMessage?: (id: string, code: number | null, stderr: string) => string | undefined;
  /** The Docker engine state found by the last discover() (`session.list` reply `docker`); undefined: unknown yet or no docker command. */
  dockerState?: () => DockerState | undefined;
  /** Wait before the Codex switch goes again to a Side that could not take it (default 30 s). */
  codexRetryMs?: number;
  /** Minimum ms between two discover() runs (default 5000; tests 0). */
  discoverMs?: number;
  onPush?: (p: PushPayload) => void;
  saved?: SavedSide[];
  save?: (sides: SavedSide[]) => void;
  /** The last list of each saved side, kept across hub runs (`side-lists.json`), so its projects stay in the sidebar while it starts. */
  cache?: { read(): Record<string, unknown>; write(c: Record<string, unknown>): void };
  /** Wait before restart 1, 2, 3 after an exit of a ready side (default 2 s, 10 s, 60 s; a 4th exit within 10 min is an error). */
  restartMs?: number[];
  /** Wait before attach try 1, 2, 3 ... of a dropped pipe; the last repeats (default 2 s, 5 s, 15 s, 30 s). */
  reconnectMs?: number[];
  /** The Sides that were attached when this Hub last ran (`side-attached.json`): the only ones a Hub start attaches to unless "Start with Claude UI" is on. */
  attached?: { read(): string[] | undefined; write(ids: string[]): void };
  /** This claude-ui's version: the local half of a version mismatch with the Hub of a Side. */
  version?: string;
  /** Wait before the one retry of a failed auto start (default 30 s). */
  retryMs?: number;
  /** Period of the discover while a saved Docker side is not running (default 30 s). */
  pollMs?: number;
  /** Local paths can be POSIX too (Linux, macOS): an unknown POSIX path then stays local. */
  posixLocal?: boolean;
  /** Folders that are this computer's whatever a side says (hub home and roots, POSIX hub); default: the home folder when posixLocal. */
  localDirs?: string[];
  /** Whether the hub has this path (default: the file system when posixLocal, else never). A side never claims an existing folder inside a local dir (GH-328). */
  localPathExists?: (p: string) => boolean;
  /** Period of the heartbeat of a pipe (default 15 s). */
  heartbeatMs?: number;
  /** Longest line a side may write (default MAX_SIDE_LINE_CHARS; tests lower it). */
  maxLineChars?: number;
}) {
  const sides = new Map<string, Side>(opts.targets.map((t) => [t.id, { ...t, state: "off", conns: new Map(), gits: new Map() }]));
  const localDirs = (opts.localDirs ?? (opts.posixLocal ? [homedir()] : [])).map((p) => posix.normalize(p).replace(/(.)\/+$/, "$1")).filter(canonical);
  const routers = new Set<Router>();
  /** Sides that still have to take the Codex switch. */
  const retries = new Map<string, NodeJS.Timeout>();
  const changeListeners = new Set<() => void>();
  const changed = () => changeListeners.forEach((l) => l());
  const runningListeners = new Set<() => void>();
  let nextConn = 1;
  let nextCall = 0;
  /** Sides with "Start with Claude UI" on: they start again with the next daemon start (a saved ID not seen yet stays saved). */
  const saved = new Map((opts.saved ?? []).map((e) => [e.id, e]));
  const persist = () => opts.save?.([...saved.values()]);
  let closing = false;
  /**
   * Sides attached at the last shutdown. Added on ready; removed when the Side ends on purpose (no Hub, mismatch, lost for good);
   * kept on Hub close, a dropped pipe and an unreachable host.
   */
  const attached = new Set(opts.attached?.read() ?? [...saved.keys()]);
  const setAttached = (id: string, on: boolean) => {
    if (closing || attached.has(id) === on) return;
    on ? attached.add(id) : attached.delete(id);
    opts.attached?.write([...attached]);
  };
  /** Started again once per daemon run. */
  const autoTried = new Set<string>();
  /** One pending timer per side: a restart after an exit, or the retry of a failed auto start. */
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const later = (id: string, ms: number, f: () => void) => {
    clearTimeout(timers.get(id));
    if (closing) return;
    const t = setTimeout(() => (timers.delete(id), f()), ms);
    t.unref();
    timers.set(id, t);
  };
  const restartMs = opts.restartMs ?? [2_000, 10_000, 60_000];
  const reconnectMs = opts.reconnectMs ?? [2_000, 5_000, 15_000, 30_000];
  /** Times of each side's exits within the last 10 minutes. */
  const exits = new Map<string, number[]>();
  /**
   * Starts a saved side the way the hub run left it: the build it last ran (or no automatic update): only what is installed;
   * another build: installed from the bundle only (no npm: the side then stays off and offers Update). A failure is retried once after `retryMs`, except a setup error the side reports (it waits for Retry).
   */
  const startSaved = (id: string, retried = false) => {
    const e = saved.get(id);
    if (closing) return;
    if (!e) {
      // "Start with Claude UI" off: only a Side attached at the last shutdown is attached again; no Hub is started.
      if (attached.has(id)) start(id, "never", undefined, undefined, true).catch(() => {});
      return;
    }
    const same = (e.key !== undefined && e.key === opts.key?.()) || e.update === false;
    // "Start with Claude UI" on is the owner's opt-in: the Side is connected and a Hub is started there when none runs (launch, not attach-only).
    start(id, same ? "never" : "needed", undefined, !same, undefined).catch((err) => {
      console.error(`starting ${id} failed:`, (err as Error).message);
      // A setup error is a fault the user fixes ("... then retry"): it waits for Retry. node_changed is transient: it keeps the one retry.
      const setup = (err as { setup?: string }).setup;
      if (!retried && !closing && sides.get(id)?.state === "error" && (!setup || setup === "node_changed")) later(id, opts.retryMs ?? 30_000, () => startSaved(id, true));
    });
  };
  const autoStart = (id: string) => {
    if (!(saved.has(id) || attached.has(id)) || autoTried.has(id)) return;
    autoTried.add(id);
    startSaved(id);
  };
  /** Last list of each saved side (projects, recent projects, sessions, worktrees). */
  const lists = new Map<string, string>();
  /** A list without its `lastActivity` times: only a change of this is written to the cache file. */
  const sig = (j: string) => j.replace(/"lastActivity":\d+,?/g, "");
  const sigs = new Map<string, string>();
  for (const [id, l] of Object.entries(opts.cache?.read() ?? {})) if (saved.has(id)) (lists.set(id, JSON.stringify(l)), sigs.set(id, sig(JSON.stringify(l))));
  const writeCache = () => opts.cache?.write(Object.fromEntries([...lists].map(([id, j]) => [id, JSON.parse(j)])));
  /** After an exit of a ready side: restart (`starting`) after the next wait, or false when it exited too often. */
  function scheduleRestart(s: Side) {
    const now = Date.now();
    const n = [...(exits.get(s.id) ?? []).filter((t) => now - t < 600_000), now];
    exits.set(s.id, n);
    if (closing || !saved.has(s.id) || n.length > restartMs.length) return false;
    Object.assign(s, { state: "starting", message: undefined });
    later(s.id, restartMs[n.length - 1]!, async () => {
      // A container that is gone is not restarted: it starts when it is listed again.
      if (isDocker(s.id) && opts.discover) {
        await refresh(true);
        if (!listed.has(s.id)) return (Object.assign(s, { state: "off", message: undefined }), autoTried.delete(s.id), exits.delete(s.id), changed());
      }
      startSaved(s.id);
    });
    return true;
  }
  /** The Back marks and Discussions each Side keeps for its own sessions (GH-1222): the Hub shows them, never stores them. Kept while the Side is offline. */
  const records = new Map<string, { marks: Settings["back"]["marks"]; byOwner: Settings["discussion"]["byOwner"]; json: string }>();
  /** A Side that left the list (no row, not saved) loses its slice at once; the listeners rebroadcast the settings. */
  const dropRecords = (id: string) => {
    if (sides.has(id) || saved.has(id)) return;
    goneListeners.forEach((l) => l(id));
    if (records.delete(id)) recordListeners.forEach((l) => l());
  };
  const recordListeners = new Set<() => void>();
  const goneListeners = new Set<(id: string) => void>();
  /** Session ID -> side, terminal ID -> side, project/session cwd -> side (not local ones). */
  const sessionSide = new Map<string, string>();
  const terminalSide = new Map<string, string>();
  const cwdSide = new Map<string, string>();
  /** Permission and question request ID -> the side that raised it; shared by every connection, so a reconnect still answers it. Bounded; a side's entries go when it exits. */
  const requestSide = new Map<string, string>();
  /** Each side's request IDs, oldest first: the cap is per side, so a side cannot push another side's request out. */
  const requestsOf = new Map<string, Set<string>>();
  const MAX_REQUESTS_PER_SIDE = 1000;
  /** Forgets a request; with `side`, only when that side owns it. */
  function forgetRequest(requestId: string, side?: string) {
    const owner = requestSide.get(requestId);
    if (!owner || (side && owner !== side)) return;
    requestSide.delete(requestId);
    requestsOf.get(owner)?.delete(requestId);
  }
  function noteRequest(id: string, p: { type?: unknown; requestId?: unknown; settled?: unknown } | undefined) {
    if (!p || (p.type !== "permission_request" && p.type !== "question") || typeof p.requestId !== "string") return;
    if (p.settled) return forgetRequest(p.requestId, id);
    // Another side's request ID stays with its first owner.
    if (requestSide.has(p.requestId)) return;
    requestSide.set(p.requestId, id);
    const mine = requestsOf.get(id) ?? requestsOf.set(id, new Set()).get(id)!;
    mine.add(p.requestId);
    // At the cap this side's oldest goes, never another side's.
    if (mine.size > MAX_REQUESTS_PER_SIDE) forgetRequest(mine.values().next().value!);
  }
  /** Per side, the clash causes it already showed a notice for in this run (GH-328: each cause shows once). */
  const clashed = new Map<string, Set<"local" | "other">>();
  /** Session IDs two or more sides named while no side owned them (GH-321): no side gets them for this hub run (GH-328: a contender exiting does not hand them to the others). */
  const contested = new Set<string>();
  const MAX_CONTESTED = 1000;
  function contest(sessionId: string, ids: string[]) {
    contested.delete(sessionId);
    contested.add(sessionId);
    if (contested.size > MAX_CONTESTED) contested.delete(contested.values().next().value!);
    for (const id of ids) clash(id, sessionId, true);
  }
  /** A side named a session ID the local daemon has or another side names: left out; says so once per cause (log) and in the side's message. */
  function clash(id: string, sessionId: string, other = false) {
    const s = sides.get(id);
    const cause = other ? "other" : "local";
    const seen = clashed.get(id) ?? new Set<"local" | "other">();
    if (!s || seen.has(cause)) return;
    clashed.set(id, seen.add(cause));
    console.error(`side ${id}: session ${sessionId} ${other ? "is named by another side too" : "exists on this computer too"}: left out (a shared ~/.claude?); other such sessions are left out silently`);
    if (s.state === "ready") {
      s.message =
        seen.size > 1
          ? `Some sessions of ${s.label} are left out: their IDs also exist on this computer or on another side (is ~/.claude shared?).`
          : `Some sessions of ${s.label} are left out: ${other ? "another side lists the same IDs" : "their IDs also exist on this computer"} (is ~/.claude shared${other ? "" : " with it"}?).`;
      changed();
    }
  }
  const write = (s: Side, frame: object) => {
    try {
      s.proc?.stdin.write(JSON.stringify(frame) + "\n");
    } catch {
      // Exited: its exit handler resets it.
    }
  };

  // Performance monitor spans (GH-272) of a start in progress; the whole start, its install phase and the wait for the first frame.
  const spans = new WeakMap<Side, { top: PerfSpanHandle; install?: PerfSpanHandle; frame?: PerfSpanHandle }>();
  const endSpans = (s: Side, all = true) => {
    const o = spans.get(s);
    if (!o) return;
    o.install?.end();
    o.frame?.end();
    o.install = o.frame = undefined;
    if (all) (o.top.end(), spans.delete(s));
  };
  const setPhase = (s: Side, phase: SidePhase | undefined) => {
    if (s.phase === phase || (phase && s.state !== "starting")) return;
    const o = spans.get(s);
    if (o) {
      o.install?.end();
      o.install = phase === "installing" ? perf.span("side.install", o.top) : undefined;
    }
    if (phase) s.phase = phase;
    else delete s.phase;
    changed();
  };

  /** The remote Hub speaks no frame schema of ours: the row shows both versions (`mismatch`) and the way out. Returns the row's message. */
  function setMismatch(s: Side, remoteVersion: string | undefined, remoteSchema: Schema | undefined) {
    const remoteOlder = !remoteSchema || remoteSchema[1] < SIDE_SCHEMA[0];
    s.mismatch = { local: opts.version ?? "unknown", remote: remoteVersion || "unknown", localSchema: [...SIDE_SCHEMA], ...(remoteSchema && { remoteSchema: [...remoteSchema] as [number, number] }), remoteOlder };
    return mismatchMessage(s.label, s.mismatch);
  }

  const updateText = (label: string) => `${label} updates when nothing runs there; it attaches by itself afterwards.`;
  /**
   * Replaces the Hub there: runs `claude-ui update` in the Side (our build is installed first). A Hub the user started installs the registry's latest and
   * restarts; a Hub an attach started retires (update.ts), and our `--start` bridge then starts this build. Resolves when that command succeeded; the
   * attach again (with backoff, up to the Grace period and a minute without a Hub) runs on in the background. Rejects with the command's last line.
   */
  async function updateRemote(id: string): Promise<void> {
    const s = sides.get(id);
    if (!s) throw new Error(`unknown side ${id}`);
    if (s.updatingRemote) return;
    if (!s.mismatch?.remoteOlder && !(s.state === "ready" && s.startedBy === "attach")) throw new Error("nothing to update");
    s.updatingRemote = true;
    const from = s.state === "ready" ? s.gen : undefined;
    // Until the Hub there is asked, this machine downloads and installs the build: the row says that (`phase`), not "when nothing runs".
    Object.assign(s, { state: s.state === "ready" ? "ready" : "starting", message: undefined, phase: "installing" });
    delete s.mismatch;
    if (s.state === "ready") s.updatePending = true;
    changed();
    const phase = (p: SidePhase | undefined) => {
      if (p) s.phase = p;
      else delete s.phase;
      changed();
    };
    const fail = (message: string) => (delete s.updatingRemote, delete s.updatePending, delete s.phase, Object.assign(s, { state: "error", message: `${s.label}: ${message}` }), changed(), new Error(message));
    let out = "";
    let code: number | null;
    try {
      const proc = await opts.spawn(id, { setup: "needed", run: "update", phase });
      phase("installing");
      proc.stdout.on("data", (d: Buffer) => (out = (out + d).slice(-2000)));
      proc.stderr.on("data", (d: Buffer) => (out = (out + d).slice(-2000)));
      code = await new Promise<number | null>((r) => proc.on("exit", r));
    } catch (e) {
      throw fail((e as Error).message);
    }
    const last = out.split("\n").map((l) => l.replace(/^claude-ui: /, "").trim()).filter((l) => l && !l.startsWith("CLAUDE_UI_")).at(-1);
    if (code !== 0) throw fail(last ?? `the update ended with exit code ${code}`);
    if (s.state === "starting") s.message = updateText(s.label);
    phase(undefined);
    // The Hub there installs and restarts (or retires) when idle: attach again when its pipe is gone; a Hub of this build replaces it.
    void (async () => {
      let downAt = Date.now();
      for (let i = 0; !closing; ) {
        if (s.state === "ready" && s.gen !== from) break;
        if (s.state === "ready") downAt = Date.now();
        else if (Date.now() - downAt > SIDE_GRACE_MINUTES * 60_000 + 60_000) return void fail("did not come back after the update");
        await new Promise((r) => setTimeout(r, s.state === "ready" ? 1000 : reconnectMs[Math.min(i++, reconnectMs.length - 1)]!).unref());
        if (s.state !== "ready" && !s.starting && !closing) await start(id, "never").catch(() => {});
      }
      delete s.updatingRemote;
      delete s.updatePending;
      changed();
    })();
  }

  /** `attach`: attach to the Hub that runs there only (a reconnect, a Hub start of a Side attached before); else a Hub is started there when none runs. */
  function start(id: string, setup: SideSetup = "needed", nodeNote?: string, bundleOnly?: boolean, attach?: boolean): Promise<void> {
    const s = sides.get(id);
    if (!s) return Promise.reject(new Error(`unknown side ${id}`));
    if (s.state === "ready") return Promise.resolve();
    if (s.starting) return s.starting;
    clearTimeout(timers.get(id));
    timers.delete(id);
    delete s.update;
    delete s.updatePending;
    delete s.mismatch;
    delete s.phase;
    delete s.bundle;
    delete s.fallback;
    delete s.nodeNote;
    if (nodeNote) s.nodeNote = nodeNote;
    // A dropped pipe keeps showing `reconnecting` while the hub attaches again.
    Object.assign(s, { state: s.lost ? "reconnecting" : "starting", message: undefined });
    changed();
    spans.set(s, { top: perf.span("side.start") });
    s.starting = (async () => {
      let proc: SideProcess;
      const spawning = perf.span("side.spawn", spans.get(s)?.top);
      try {
        proc = await opts.spawn(s.id, {
          setup: attach ? "never" : setup,
          ...(attach && { attach }),
          ...(nodeNote && { pinned: true }),
          ...(bundleOnly && { bundleOnly: true }),
          phase: (p) => setPhase(s, p),
          install: (i) => {
            if (s.state !== "starting") return;
            if ("bundle" in i) s.bundle = true;
            else (delete s.bundle, (s.fallback = i.fallback));
            changed();
          },
        });
        spawning.end();
        const o = spans.get(s);
        if (o) o.frame = perf.span("side.firstFrame", o.top);
      } catch (e) {
        spawning.end();
        const raw = (e as Error).message;
        const message = (raw.startsWith(s.label) ? raw : `${s.label}: ${raw}`) + fallbackNote(s);
        delete s.phase;
        // A dropped container that does not run: the next poll that lists it starts it again (GH-1340).
        if (s.lost && isDocker(s.id)) (delete s.lost, autoTried.delete(s.id));
        Object.assign(s, { state: "error", message, proc: undefined });
        changed();
        throw new Error(message);
      }
      await new Promise<void>((resolve, reject) => {
      s.proc = proc;
      // The Hub there checks our schema range first (ADR 0009).
      write(s, { hello: { schema: SIDE_SCHEMA } });
      let setupError: string | undefined;
      let setupCode: string | undefined;
      let setupDetail = "";
      /** The remote Hub speaks no schema of ours (its `ready` frame, or no attach socket): no attach, no reconnect. */
      let mismatched = false;
      let mismatchText = "";
      let stderr = "";
      // The tail below keeps 2000 chars; a long stack would push the crash line out, so it is remembered as it arrives
      // (`partial` carries an unfinished line over to the next chunk).
      const CRASH = /claude-ui daemon: (?:uncaughtException|unhandledRejection): (.*)/;
      let crashLine: string | undefined;
      let partial = "";
      proc.stderr.on("data", (d: Buffer) => {
        stderr = (stderr + d).slice(-2000);
        const rows = (partial + d).split("\n");
        partial = rows.pop()!.slice(-2000);
        for (const row of rows) crashLine = CRASH.exec(row)?.[1] ?? crashLine;
      });
      proc.stdin.on("error", () => {});
      let dropped = 0;
      let seen = Date.now();
      lines(proc.stdout, (line) => {
        const phase = /^CLAUDE_UI_PHASE (installing|starting)$/.exec(line.trim());
        if (phase) return setPhase(s, phase[1] as SidePhase);
        const setup = /^CLAUDE_UI_SETUP (\S+) ?(.*)$/.exec(line.trim());
        if (setup) return void ((setupCode = setup[1]), (setupDetail = setup[2]!.trim()), (setupError = setupMessage(setup[1]!, setup[2]!, s.label, kindOf(s.id) === "ssh" ? "host" : isDocker(s.id))));
        const parsed = parseSideFrame(line);
        if ("error" in parsed) {
          // Before the first frame this is shell start-up output (motd, .bashrc): not logged. Later lines are logged, at most 20 per run.
          if (s.state === "ready" && dropped++ < 20) console.error(`side ${s.id}: dropped a line (${parsed.error}, ${line.length} chars) ${logPrefix(line)}`);
          return;
        }
        const f = parsed.frame;
        seen = Date.now();
        if (f.kind === "hb") return;
        if (f.kind === "git") {
          const call = s.gits.get(f.g);
          if (!call) return;
          s.gits.delete(f.g);
          clearTimeout(call.timer);
          const stdout = Buffer.from(f.out, "base64");
          if (!f.error) call.ok({ stdout, stderr: f.err });
          else call.fail(Object.assign(new Error(f.error.message), { stderr: f.err, stdout, killed: !!f.error.killed, code: f.error.code, signal: f.error.signal ?? undefined }));
          return;
        }
        if (f.kind === "ready") {
          if (!f.schema || !schemaOverlap(f.schema, SIDE_SCHEMA)) return void ((mismatched = true), (mismatchText = setMismatch(s, f.version, f.schema)), proc.kill());
          endSpans(s, false);
          delete s.phase;
          delete s.bundle;
          delete s.fallback;
          clashed.delete(s.id);
          Object.assign(s, { state: "ready", message: undefined, killTree: f.killTree, running: undefined, startedBy: f.startedBy, gen: (s.gen ?? 0) + 1 });
          // A Hub that an attach started and that runs another build is replaced by this build once nothing runs there; a Hub the user started is never touched.
          if (f.startedBy === "attach" && opts.key && saved.get(s.id)?.update !== false && isNewerBuild(safeKey(opts.key()), f.build)) queueMicrotask(() => void updateRemote(s.id).catch((e: Error) => console.error(`updating ${s.id} failed: ${e.message}`)));
          delete s.lost;
          setAttached(s.id, true);
          clearInterval(s.beat);
          if (f.hb) {
            // A heartbeat: a frame both ways every period; 3 missed ends the pipe (the exit handler reconnects).
            const ms = opts.heartbeatMs ?? 15_000;
            // The Grace period of a Hub the attach started; a Hub the user started ignores it.
            write(s, { grace: SIDE_GRACE_MINUTES * 60_000 });
            s.beat = setInterval(() => (Date.now() - seen >= 3 * ms ? proc.kill() : write(s, { hb: 1 })), ms);
            s.beat.unref();
          }
          // An opt-in kind (SSH) is remembered only once "Start with Claude UI" is on; a saved one keeps its key fresh.
          if (!startOptIn(s.id) || saved.has(s.id)) (saved.set(s.id, { ...saved.get(s.id), id: s.id, key: opts.key?.() }), persist());
          resolve();
          routers.forEach((r) => r.attach(s.id));
          changed();
        } else if (f.kind === "running") {
          if (s.running !== f.running) (s.running = f.running), runningListeners.forEach((l) => l());
        } else if (f.kind === "push") {
          // A side notifies for its own sessions only (GH-279): not for one another side owns.
          const owner = sessionSide.get(f.push.sessionId);
          if (!owner || owner === s.id) opts.onPush?.(f.push);
        }
        else s.conns.get(f.c)?.(f.m);
      }, opts.maxLineChars ?? MAX_SIDE_LINE_CHARS, () => console.error(`side ${s.id}: dropped a line (too long, more than ${opts.maxLineChars ?? MAX_SIDE_LINE_CHARS} chars)`));
      proc.on("exit", (code) => {
        clearInterval(s.beat);
        const wasReady = s.state === "ready";
        // A crashed side logs `claude-ui daemon: uncaughtException: <error>` first; Node's own fatal print ends in frames and a `Node.js vX` trailer.
        const crash = CRASH.exec(partial)?.[1] ?? crashLine;
        const tail = (
          crash ??
          stderr
            .trim()
            .split("\n")
            .filter((l) => l.trim() && !/cannot set terminal process group|no job control|^Node\.js v\d/.test(l))
            .slice(-3)
            .join(" ")
        )
          .trim()
          .slice(0, 300);
        const message =
          (setupError ??
          opts.exitMessage?.(s.id, code, stderr) ??
          (wasReady
            ? `${s.label} stopped (exit code ${code})${code && tail ? `: ${tail}` : ""}. Retry to start it again.`
            : `${s.label} could not start (exit code ${code})${tail ? `: ${tail}` : ""}.`)) + (wasReady ? "" : fallbackNote(s));
        // Nothing installed and none asked for (setup `never`): the side is as it was before, not failed.
        const notInstalled = !wasReady && setupCode === "not_installed";
        // An attach found no Hub there (its Grace period ran out): off, with the way back.
        const noDaemon = !wasReady && setupCode === "no_daemon";
        if (notInstalled) s.update = true;
        delete s.phase;
        // A Hub there without an attach socket (a release before ADR 0009, or a Windows Hub): a version mismatch too.
        if (!wasReady && setupCode === "hub_no_attach") (mismatched = true), (mismatchText = setMismatch(s, setupDetail, undefined));
        // The Node.js found there did not start claude-ui: once, start again with the pinned one (never a dead end).
        if (!wasReady && setupCode === "node_unusable" && !nodeNote) {
          const why = `it did not start claude-ui${setupDetail ? ` (${setupDetail.slice(0, 200)})` : ""}`;
          console.error(`side ${s.id}: the Node.js found there ${why}; starting again with claude-ui's own Node.js`);
          Object.assign(s, { state: "off", message: undefined, proc: undefined, starting: undefined });
          s.conns.clear();
          start(id, setup, why, bundleOnly).then(resolve, reject);
          return;
        }
        // The Hub there outlives the pipe. Attach again with backoff (`reconnecting`) until the Grace period must have run out.
        const updating = !!s.updatingRemote;
        const lost = !closing && !noDaemon && !notInstalled && !mismatched && !updating ? (s.lost ?? (wasReady ? { at: Date.now(), tries: 0 } : undefined)) : undefined;
        if (lost && Date.now() - lost.at < SIDE_GRACE_MINUTES * 60_000 + 60_000) {
          s.lost = { ...lost, tries: lost.tries + 1 };
          Object.assign(s, { state: "reconnecting", message: undefined, proc: undefined, starting: undefined });
          later(s.id, reconnectMs[Math.min(s.lost.tries, reconnectMs.length) - 1]!, () => start(s.id, "never", undefined, undefined, true).catch(() => {}));
        } else {
          // The reconnect window ran out: the Hub there is gone for good.
          if (s.lost) setAttached(s.id, false);
          delete s.lost;
        }
        if ((noDaemon || notInstalled || mismatched) && !updating) setAttached(s.id, false);
        // An exit of a ready side, or no Hub left in a WSL distro or container (it restarted): it comes back by itself (Starting…) unless it exits again and again. An SSH host starts a Hub on "Start with Claude UI" only.
        const restarting = !s.lost && !mismatched && !updating && (wasReady || (noDaemon && !startOptIn(s.id))) && scheduleRestart(s);
        if (mismatched && updating) delete s.mismatch;
        Object.assign(s, restarting || s.lost ? {} : updating ? { state: "starting", message: updateText(s.label) } : mismatched ? { state: "error", message: mismatchText } : notInstalled ? { state: "off", message: undefined } : noDaemon ? { state: "off", message } : { state: "error", message }, { proc: undefined, starting: undefined });
        s.conns.clear();
        s.running = false;
        for (const [gid, c] of s.gits) {
          clearTimeout(c.timer);
          c.fail(new SideGone(`${s.label} stopped`, true));
          s.gits.delete(gid);
        }
        for (const reqId of [...(requestsOf.get(s.id) ?? [])]) forgetRequest(reqId);
        // A mismatch rejects with what the row says (both versions, the way out), not the setup code.
        if (!wasReady) reject(Object.assign(new Error(mismatched && !updating ? mismatchText : message), setupCode && { setup: setupCode }));
        routers.forEach((r) => r.detach(s.id));
        changed();
      });
      });
    })().finally(() => (endSpans(s), (s.starting = undefined)));
    return s.starting;
  }

  function open(id: string, onMessage: (m: ServerMessage) => void): Conn | undefined {
    const s = sides.get(id);
    if (s?.state !== "ready") return undefined;
    const c = nextConn++;
    s.conns.set(c, onMessage);
    write(s, { c, o: 1 });
    return {
      send: (m) => write(s, { c, m }),
      close: () => {
        s.conns.delete(c);
        write(s, { c, x: 1 });
      },
    };
  }

  const exists = opts.localPathExists ?? ((p: string) => !!opts.posixLocal && existsSync(p));
  /** A local folder, whatever a side says (GH-320): a local dir or a parent of one; a folder inside a local dir that exists on the hub (GH-328); a local cwd, a parent or a sub-folder of one. */
  function localFolder(p: string): boolean {
    return localDirs.some((d) => within(d, p) || (p !== d && within(p, d) && exists(p))) || [...cwdSide].some(([c, s]) => s === LOCAL_SIDE && (within(c, p) || within(p, c)));
  }
  /** Records that side `id` has cwd `p`; refused (false) when `p` is not canonical or is a local folder. */
  function claimCwd(id: string, p: unknown): boolean {
    if (typeof p !== "string" || !canonical(p) || localFolder(p)) return false;
    cwdSide.set(p, id);
    return true;
  }
  /** `p` is local (POSIX hub): side entries that are its parents or sub-folders go back to local. */
  function markLocal(p: unknown) {
    if (!opts.posixLocal || typeof p !== "string" || !p.startsWith("/")) return;
    for (const [c, s] of cwdSide) if (s !== LOCAL_SIDE && (within(c, p) || within(p, c))) cwdSide.delete(c);
    cwdSide.set(p, LOCAL_SIDE);
  }

  /**
   * Owner of each terminal and cwd a side's reply names. Only for a reply to a request the router forwarded to that side
   * (createRouter drops the rest). Sessions are not learned here: the router claims them (GH-279). A cwd counts only from a
   * reply to `project.open` or from the cwd of a session the side owns (GH-320), and never a local folder (claimCwd).
   */
  function learn(id: string, m: ServerMessage, kind: string) {
    if (m.type !== "reply" || !m.result || typeof m.result !== "object") return;
    const r = m.result as { cwd?: unknown; session?: { id?: unknown; cwd?: unknown }; terminal?: { id?: unknown }; terminals?: { id?: unknown }[] };
    if (typeof r.session?.id === "string" && sessionSide.get(r.session.id) === id) claimCwd(id, r.session.cwd);
    if (kind === "project.open" || kind === "project.create" || kind === "project.clone") claimCwd(id, r.cwd);
    if (typeof r.terminal?.id === "string") terminalSide.set(r.terminal.id, id);
    if (Array.isArray(r.terminals)) r.terminals.forEach((t) => typeof t?.id === "string" && terminalSide.set(t.id, id));
  }

  /**
   * Side of a path: a Windows path is local; a POSIX path belongs to the side of the longest known cwd containing it (on a
   * POSIX hub the local list's cwds count too: "local"), else to the only ready side. ponytail: the same POSIX path in two
   * sides goes to the one learned last, and a bind mount at the same path on the host and in a container goes to local on a
   * POSIX hub; carry the side in every request if that matters.
   */
  function pathSide(p: unknown): string | undefined {
    if (typeof p !== "string" || !p.startsWith("/")) return undefined;
    let best: [string, string] | undefined;
    for (const [cwd, id] of cwdSide) if (within(p, cwd) && (!best || cwd.length > best[0].length)) best = [cwd, id];
    if (best || opts.posixLocal) return best?.[1];
    const ready = [...sides.values()].filter((s) => s.state === "ready");
    return ready.length === 1 ? ready[0]!.id : undefined;
  }

  /** One check per side at a time: a second request gets the running one's answer. */
  const checking = new Map<string, Promise<SideCheck>>();
  /**
   * `side.check`: read-only. A ready side answers `running` and a starting one `starting` without running anything; otherwise
   * `opts.check` looks at it (never rejects; no answer in `checkMs`: blocked `unreachable`).
   */
  function check(id: string): Promise<SideCheck> {
    const s = sides.get(id)!;
    const key = opts.key?.() ?? "";
    const facts = (running: boolean): SideCheck["facts"] => ({ reachable: true, running, installed: "current" });
    if (s.state === "ready") return Promise.resolve({ verdict: "running", key, facts: facts(true) });
    if (s.state === "starting") return Promise.resolve({ verdict: "starting", key, facts: facts(true), ...(s.phase && { phase: s.phase }) });
    const running = checking.get(id);
    if (running) return running;
    const docker = isDocker(id);
    const ms = opts.checkMs ?? 30_000;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<SideCheck>((resolve) => (timer = setTimeout(() => resolve(blockedCheck(key, s.label, "unreachable", { docker, detail: "no answer in time" })), ms)));
    const asked = (opts.check ? opts.check(id) : Promise.resolve(blockedCheck(key, s.label, "check_failed", { docker, detail: "this version of Claude UI cannot check it" }))).catch((e) => blockedCheck(key, s.label, "check_failed", { docker, detail: (e as Error).message }));
    const p = Promise.race([asked, timeout]).finally(() => (clearTimeout(timer), checking.delete(id)));
    checking.set(id, p);
    return p;
  }

  for (const id of new Set([...saved.keys(), ...attached])) if (sides.has(id)) autoStart(id);

  let lastDiscover = 0;
  /** IDs the last discover() listed. */
  let listed = new Set<string>();
  let discovering: Promise<void> | undefined;
  /** Discovered sides (Docker containers): they come and go with their containers. */
  const dynamic = new Set<string>();
  /** Lists the dynamic sides again (throttled, one at a time): new ones join as off, vanished ones leave unless started or failed. */
  function refresh(force = false): Promise<void> {
    if (!opts.discover) return Promise.resolve();
    if (discovering) return discovering;
    if (!force && Date.now() - lastDiscover < (opts.discoverMs ?? 5000)) return Promise.resolve();
    lastDiscover = Date.now();
    const before = opts.dockerState?.();
    return (discovering = opts
      .discover()
      .then(
        (found) => {
          // The Docker engine state (down, empty, ok) is part of the list: a change alone sends sessions.changed, so an open dialog updates its hint.
          let diff = opts.dockerState?.() !== before;
          const ids = new Set(found.map((t) => t.id));
          listed = ids;
          // A container that is gone may start again when it is listed again (GH-1340).
          for (const id of autoTried) if (isDocker(id) && !ids.has(id)) autoTried.delete(id);
          for (const t of found)
            if (!sides.has(t.id)) {
              sides.set(t.id, { ...t, state: "off", conns: new Map(), gits: new Map() });
              dynamic.add(t.id);
              diff = true;
            }
          for (const id of dynamic)
            if (!ids.has(id) && sides.get(id)?.state === "off") {
              sides.delete(id);
              dynamic.delete(id);
              autoTried.delete(id);
              dropRecords(id);
              diff = true;
            }
          if (diff) changed();
          found.forEach((t) => autoStart(t.id));
        },
        () => {},
      )
      .finally(() => (discovering = undefined)));
  }

  // A saved Docker side that is not running starts when its container runs again, without a browser asking for a list.
  const poll = opts.discover
    ? setInterval(() => {
        if ([...saved.keys()].some((id) => isDocker(id) && !["ready", "starting"].includes(sides.get(id)?.state ?? ""))) void refresh(true);
      }, opts.pollMs ?? 30_000)
    : undefined;
  poll?.unref();

  /** The side row of a saved ID the hub does not list. */
  const missingRow = (id: string): SideInfo => ({ id, label: sideTarget(kindOf(id) ?? "wsl", nameOf(id)).label, state: "off", missing: true, autoStart: true });

  return {
    /** Every side, local first. */
    list: (): SideInfo[] => [
      { id: LOCAL_SIDE, label: opts.localLabel ?? "Windows", state: "ready" },
      ...[...sides.values()].map(({ id, label, state, message, phase, bundle, fallback, nodeNote, update, updatePending, mismatch }) => ({ id, label, state, ...(message && { message }), ...(mismatch && { mismatch }), ...(phase && (state === "starting" || (state === "ready" && updatePending)) && { phase }), ...(bundle && state === "starting" && { bundle }), ...(fallback && (state === "starting" || state === "error" || (state === "off" && update)) && { fallback }), ...(nodeNote && state === "starting" && { nodeNote }), ...(saved.has(id) && { autoStart: true as const }), ...(updatePending && state === "ready" && { updatePending: true as const }), ...(saved.get(id)?.update === false && { autoUpdate: false as const }), ...(update && state === "off" && { update: true as const }) })),
      ...[...saved.keys()].filter((id) => !sides.has(id)).map(missingRow),
    ],
    /** "Start with Claude UI" / "Update automatically" (side.prefs). False: no such side. Turning start on starts nothing now. */
    prefs(id: string, p: { start?: boolean; update?: boolean }): boolean {
      if (!sides.has(id) && !saved.has(id)) return false;
      if (p.start === false) {
        saved.delete(id);
        dropRecords(id);
        // A restart waiting for its timer shows `starting`: with the timer gone the side is off.
        const s = sides.get(id);
        clearTimeout(timers.get(id));
        if (timers.delete(id) && s && s.state === "starting" && !s.starting) Object.assign(s, { state: "off", message: undefined });
        if (lists.delete(id)) (sigs.delete(id), writeCache());
      } else if (p.start === true && !saved.has(id)) {
        saved.set(id, { id });
        // Next hub start, not now (a listed container would start at once).
        autoTried.add(id);
      }
      const e = saved.get(id);
      if (e && p.update !== undefined) p.update ? delete e.update : (e.update = false);
      persist();
      changed();
      return true;
    },
    /** Remembers a saved side's list when it changed. */
    remember(id: string, list: unknown) {
      const j = JSON.stringify(list);
      if (!saved.has(id)) return;
      lists.set(id, j);
      if (sigs.get(id) === sig(j)) return;
      sigs.set(id, sig(j));
      writeCache();
    },
    /** Last lists of the saved sides that are not ready. */
    cached: (): [string, unknown][] => [...lists].filter(([id]) => saved.has(id) && sides.get(id)?.state !== "ready").map(([id, j]) => [id, JSON.parse(j)]),
    docker: () => opts.dockerState?.(),
    has: (id: string) => sides.has(id),
    /** The Hub there was started by an attach (ADR 0009): only such a Hub gets this Hub's settings; a Hub the user started keeps its own. */
    attachStarted: (id: string) => sides.get(id)?.startedBy === "attach",
    check,
    ready: () => [...sides.values()].filter((s) => s.state === "ready").map((s) => s.id),
    /** The ready `wsl:<x>` side whose distro `<x>` equals `distro` (case-insensitive). */
    wslReady: (distro: string) => [...sides.values()].find((s) => s.state === "ready" && s.id.toLowerCase() === `wsl:${distro}`.toLowerCase())?.id,
    /** Runs git in a ready side; rejects `SideGone` when it is not ready or ends meanwhile. */
    git(id: string, o: GitRunOptions): Promise<GitRunOutput> {
      const s = sides.get(id);
      if (s?.state !== "ready" || !s.proc) return Promise.reject(new SideGone(`${id} is not running`));
      if (o.killTree && !s.killTree) {
        const m = `The WSL side of ${id.replace(/^wsl:/, "")} runs an older version and cannot end a timed-out git; restart it (Settings › Sides).`;
        return Promise.reject(Object.assign(new Error(m), { stderr: m, stdout: Buffer.alloc(0) }));
      }
      const gid = ++nextGit;
      return new Promise((ok, fail) => {
        const timer = setTimeout(() => {
          s.gits.delete(gid);
          fail(Object.assign(new Error("git timed out"), { killed: true, stderr: "", stdout: Buffer.alloc(0) }));
        }, (o.timeout ?? 30_000) + 10_000);
        timer.unref();
        s.gits.set(gid, { ok, fail, timer });
        write(s, { g: gid, git: { cwd: o.cwd, args: o.args, env: o.env, input: o.input, timeout: o.timeout, maxBuffer: o.maxBuffer, killTree: o.killTree } });
      });
    },
    /** A manual start (Retry, Update, Open project): the exit count starts again. */
    start: (id: string, setup?: SideSetup) => (exits.delete(id), start(id, setup)),
    updateRemote,
    refresh,
    /** `ssh.add`: the host is written, then listed at once (the list is read again, not waited for). Resolves with the Side id. */
    async addSshHost(command: string, alias?: string): Promise<string> {
      if (!opts.addSshHost) throw new Error("ssh is not available on this machine.");
      const a = opts.addSshHost(command, alias);
      await refresh(true);
      return sideTarget("ssh", a).id;
    },
    /** The hub can add SSH hosts, so the web shows the SSH kind with no host yet. */
    sshAvailable: !!opts.addSshHost,
    posixLocal: !!opts.posixLocal,
    open,
    /** One request to a ready Side on its own short connection (the Assistant's cross-side tools): its reply or error; `side_not_ready` when it is not ready, `side_timeout` after `timeoutMs`. Never rejects. `onStream`: a request that streams (`sessions.search`) hands each streamed message to it and resolves with the reply or error; without it the first streamed message resolves the call. */
    call(id: string, msg: ClientMessage, timeoutMs = LOOKUP_TIMEOUT_MS, onStream?: (m: ServerMessage) => void, signal?: AbortSignal): Promise<ServerMessage> {
      const label = sides.get(id)?.label ?? id;
      const fail = (code: string, message: string): ServerMessage => ({ type: "error", reqId: msg.reqId, code, message }) as ServerMessage;
      const reqId = `hub-call:${++nextCall}`;
      return new Promise((resolve) => {
        let timer: NodeJS.Timeout | undefined;
        let conn: Conn | undefined;
        const abort = () => done(fail("aborted", "aborted"));
        const done = (m: ServerMessage) => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
          conn?.close();
          resolve(m);
        };
        conn = open(id, (m) => {
          if ((m as { reqId?: string }).reqId !== reqId) return;
          if (onStream && isStreamed(m)) return onStream({ ...m, reqId: msg.reqId } as ServerMessage);
          done({ ...m, reqId: msg.reqId } as ServerMessage);
        });
        if (!conn) return resolve(fail("side_not_ready", `${label} is not running`));
        timer = setTimeout(() => done(fail("side_timeout", `${label} did not answer in ${timeoutMs} ms`)), timeoutMs);
        // An aborted caller closes the connection (the Side stops its scan). Listened before the send: an answer may arrive inside it.
        signal?.addEventListener("abort", abort, { once: true });
        conn.send({ ...msg, reqId } as ClientMessage);
        if (signal?.aborted) abort();
      });
    },
    /**
     * Codex stayed on at Side `id` when the Hub turned it off (`codex_busy`): the switch alone goes again, with the Hub's value of that moment, until the Side takes it.
     * One timer per Side, whatever pages are open. It ends when the Side stops or its user starts it: the next sync decides.
     */
    retryCodex(id: string, on: () => boolean) {
      if (retries.has(id)) return;
      const next = () => retries.set(id, setTimeout(() => void again(), opts.codexRetryMs ?? 30_000).unref());
      const again = async () => {
        const r = this.attachStarted(id) ? await this.call(id, { type: "settings.set", patch: { codex: { enabled: on() } }, reqId: "" } as ClientMessage, 10_000) : undefined;
        if (retries.has(id) && r?.type === "error" && (r.code === "codex_busy" || r.code === "side_timeout")) next();
        else retries.delete(id);
      };
      next();
    },
    learn,
    requestSide,
    noteRequest,
    forgetRequest,
    clash,
    contest,
    contested,
    /** A Side's settings (a `settings_changed` or a `settings.get` reply): its record slice is kept; a change calls the `onRecords` listeners. A malformed or absent section (an older build) counts as empty. */
    setRecords(id: string, settings: unknown) {
      const sec = (k: string, f: string) => ((settings as Record<string, Record<string, unknown> | undefined> | null | undefined)?.[k]?.[f]);
      const marks = sec("back", "marks");
      const byOwner = sec("discussion", "byOwner");
      const slice = { marks: marksOk(marks) ? marks : {}, byOwner: discussionsOk(byOwner) ? byOwner : {} };
      const json = JSON.stringify(slice);
      if (records.get(id)?.json === json) return;
      records.set(id, { ...slice, json });
      recordListeners.forEach((l) => l());
    },
    /** The record slices of the Sides this Hub lists (a Side that is gone from the list drops out). */
    records: () => [...records].filter(([id]) => sides.has(id) || saved.has(id)).map(([id, r]) => [id, r] as const),
    /** A Side left the list: no row and not saved. */
    onGone(l: (id: string) => void) {
      goneListeners.add(l);
      return () => void goneListeners.delete(l);
    },
    onRecords(l: () => void) {
      recordListeners.add(l);
      return () => void recordListeners.delete(l);
    },
    sessionSide,
    terminalSide,
    cwdSide,
    claimCwd,
    markLocal,
    pathSide,
    onChange(l: () => void) {
      changeListeners.add(l);
      return () => void changeListeners.delete(l);
    },
    /** GH-523: a ready side reports a session running or waiting (keep computer awake). */
    anyRunning: () => [...sides.values()].some((s) => s.state === "ready" && !!s.running),
    onRunning(l: () => void) {
      runningListeners.add(l);
      return () => void runningListeners.delete(l);
    },
    addRouter: (r: Router) => void routers.add(r),
    removeRouter: (r: Router) => void routers.delete(r),
    close: () => {
      closing = true;
      clearInterval(poll);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      retries.forEach((t) => clearTimeout(t));
      retries.clear();
      sides.forEach((s) => s.proc?.kill());
    },
  };
}

export type Sides = ReturnType<typeof createSides>;
type Router = { attach(id: string): void; detach(id: string): void };

/** The local daemon's answer to one message: its reply or error. */
type LocalCall = (msg: ClientMessage) => Promise<ServerMessage>;

type ListLike = { engines?: unknown[]; sessions: { id: string; cwd: string; lastActivity: number }[]; projects: string[]; recentProjects: { cwd: string; lastActivity: number }[]; worktrees?: Record<string, { path: string }[]>; origins?: Record<string, string> };

/** Session IDs a side has, through `ask` (one request to that side): `session.ids`; an older side without it: the IDs of its list (added projects only). None on error or timeout. */
export async function sessionIdsOf(ask: (msg: ClientMessage, timeoutMs: number) => Promise<ServerMessage>, timeoutMs: number): Promise<Set<string>> {
  const a = await ask({ type: "session.ids", reqId: "" } as ClientMessage, timeoutMs);
  const r = a.type === "reply" ? (a.result as { ids?: unknown } | null) : undefined;
  if (Array.isArray(r?.ids)) return new Set(r.ids.filter((x): x is string => typeof x === "string"));
  if (a.type !== "error" || a.code !== "unknown_type") return new Set();
  const l = await ask({ type: "session.list", reqId: "" } as ClientMessage, timeoutMs);
  const rows = l.type === "reply" ? (l.result as ListLike | null)?.sessions : undefined;
  return new Set(Array.isArray(rows) ? rows.flatMap((x) => (typeof x?.id === "string" ? [x.id] : [])) : []);
}

/**
 * Per browser connection: forwards each request to its side and merges the answers that span sides. `local` handles a
 * message in this daemon and sends to the browser; `localCall` returns the local answer instead. `isLocalSession`: this
 * daemon has the session (live or as a transcript inside its roots).
 */
export function createRouter(opts: {
  sides: Sides;
  send: (m: ServerMessage) => void;
  local: (msg: ClientMessage) => Promise<void>;
  localCall: LocalCall;
  isLocalSession: (id: string) => Promise<boolean>;
  /** The local IDs of the cached transcript scan: session.list claims answer from it instead of one `isLocalSession` lookup per side ID. Absent: `isLocalSession`. */
  localSessionIds?: () => Promise<Set<string>>;
  /** fs.media of a side's path: the hub serves it (server.ts sideMedia); `call` asks that side. Absent: refused with side_unsupported. */
  /** Longest wait for one media piece from a side (default MEDIA_PIECE_TIMEOUT_MS). */
  mediaTimeoutMs?: number;
  /** Longest wait for a side's list in the lookup of an unlisted session ID (default LOOKUP_TIMEOUT_MS); no answer: the side lists nothing. */
  lookupTimeoutMs?: number;
  /** Codex is on at this Hub (default: off). */
  codexOn?: () => boolean;
  /** The user's own name of a Side (Settings `labels.sides`). */
  sideName?: (id: string) => string | undefined;
  media?: (id: string, msg: Extract<ClientMessage, { type: "fs.media" }>, call: (m: ClientMessage) => Promise<ServerMessage>) => Promise<ServerMessage>;
  /** The Scheduled tasks of the Sides (side-schedules.ts). Absent: a Side takes none. */
  schedules?: Pick<SideSchedules, "list" | "ownerOf" | "refuse">;
  /** artifact.preview of a side's session: the hub forwards it, issues its own URL for the side's page and streams the bytes (server.ts sidePage); `call` asks that side. Absent: refused with side_unsupported. */
  page?: (id: string, msg: ClientMessage, call: (m: ClientMessage) => Promise<ServerMessage>) => Promise<ServerMessage>;
  /** mcp.authenticate for a Side: the hub offers its own callback page (server.ts, mcp-callback.ts); `call` asks that side. Absent: forwarded as is. */
  signIn?: (id: string, msg: Extract<ClientMessage, { type: "mcp.authenticate" }>, call: (m: ClientMessage) => Promise<ServerMessage>) => Promise<ServerMessage>;
  /** The browser's list reply: a delta against the `since` version when the daemon holds it (server.ts listVersions, GH-767). Absent: the whole list. Only for a request with `since` (a string, empty for the first one). The lists the router asks of the sides and of the local daemon carry no `since`. */
  encodeList?: (result: ListLike & object, since: unknown) => object;
  /** A side created a session for a forwarded session.create (`engine`: the session's): the Hub records the Project's last choice (server.ts rememberLastUsed). */
  onCreated?: (side: string, msg: Extract<ClientMessage, { type: "session.create" }>, engine: Engine) => void;
}) {
  const { sides, send } = opts;
  const conns = new Map<string, Conn>();
  /** Answers of side requests the router asked itself (merged lists, fan-outs), by internal reqId. */
  const own = new Map<string, (m: ServerMessage) => void>();
  /** Calls waiting for a side's answer, by their hub reqId: detach settles them. */
  const pending = new Map<string, { id: string; settle: (m: ServerMessage) => void; type: string }>();
  let nextReq = 1;
  /** Requests forwarded to each side, by the browser's reqId: only a reply or error to one of these is accepted from that side (GH-279). */
  const forwarded = new Map<string, Map<string, string>>();
  /** session.create requests forwarded to a side (`<side>\0<reqId>`), until its answer: a reply calls `onCreated`. */
  const creates = new Map<string, Extract<ClientMessage, { type: "session.create" }>>();
  /** Sessions this connection subscribed on a Side (session ID -> side): their feed ends with the Side's pipe, so a new attach names them (GH-1342). */
  const followed = new Map<string, string>();
  const { noteRequest, requestSide, forgetRequest } = sides;
  /**
   * A side owns a session ID only when it was told so by a reply to a request it was sent (or by its own /clear heir): never an
   * ID the local daemon has or another side owns. Returns whether `id` now belongs to `side`.
   */
  async function claimSession(side: string, sessionId: string, isLocal: (id: string) => Promise<boolean> = opts.isLocalSession): Promise<boolean> {
    const owner = sides.sessionSide.get(sessionId);
    if (owner) return owner === side;
    if (sides.contested.has(sessionId)) return false;
    if (await isLocal(sessionId)) return sides.clash(side, sessionId), false;
    // Another claim may have won while the local check ran.
    const now = sides.sessionSide.get(sessionId);
    if (now) return now === side;
    if (sides.contested.has(sessionId)) return false;
    sides.sessionSide.set(sessionId, side);
    return true;
  }
  const noteReply = async (id: string, m: Extract<ServerMessage, { type: "reply" }>, kind: string): Promise<boolean> => {
    const r = m.result as { session?: { id?: unknown }; snapshot?: { heads?: { part?: unknown }[]; page?: { parts?: unknown[] }; aux?: { part?: unknown }[] }; page?: { parts?: unknown[] } } | null;
    if (!r || typeof r !== "object") return true;
    if (typeof r.session?.id === "string" && !(await claimSession(id, r.session.id))) return false;
    sides.learn(id, m, kind);
    const parts = [...(r.snapshot?.heads?.map((h) => h.part) ?? []), ...(r.snapshot?.page?.parts ?? []), ...(r.snapshot?.aux?.map((a) => a.part) ?? []), ...(r.page?.parts ?? [])];
    // A snapshot answered to `known` holds {ref} entries (GH-771): not parts, nothing to note.
    for (const p of parts) if (!(p && typeof p === "object" && "ref" in p)) noteRequest(id, p as never);
    return true;
  };
  const codexReply = (m: Extract<ServerMessage, { type: "reply" }>, kind: string): ServerMessage => {
    const result = codexReplyOf(kind, m.result);
    return result === undefined ? { type: "error", reqId: m.reqId, code: "side_failed", message: "The Claude UI there gave an answer that this one cannot read." } : { ...m, result };
  };
  const sideConflict = (reqId: string): ServerMessage => ({ type: "error", reqId, code: "side_conflict", message: "more than one side has this session" });
  const conflict = (m: ServerMessage & { reqId?: string }): ServerMessage => ({ type: "error", reqId: m.reqId, code: "side_conflict", message: "the side named a session it does not own" });
  /** One message of side `id`, after the ones before it (a claim may wait for the local check). */
  const onSide = async (id: string, m: ServerMessage) => {
    if (m.type === "reply" || m.type === "error" || isStreamed(m)) {
      const reqId = m.reqId;
      let kind = "";
      if (reqId && own.has(reqId)) {
        // A hub request: only the side it was sent to answers it.
        if (pending.get(reqId)?.id !== id) return;
        if (m.type === "reply" && !(await noteReply(id, m, pending.get(reqId)!.type))) return own.get(reqId)!(conflict(m)), own.delete(reqId);
        own.get(reqId)?.(m);
        own.delete(reqId);
        return;
      }
      // An error may carry no reqId (a message the side could not parse); everything else answers a forwarded request.
      if (!(m.type === "error" && !reqId)) {
        const f = forwarded.get(id);
        if (!reqId || !f?.has(reqId)) return;
        kind = f.get(reqId)!;
        // A search streams results before its reply.
        if (!isStreamed(m)) f.delete(reqId);
      }
      const create = kind === "session.create" && reqId ? creates.get(`${id}\0${reqId}`) : undefined;
      if (create) creates.delete(`${id}\0${reqId}`);
      if (m.type === "reply" && !(await noteReply(id, m, kind))) return send(conflict(m));
      if (create && m.type === "reply") {
        const engine = (m.result as { session?: { engine?: unknown } } | null)?.session?.engine ?? create.engine ?? DEFAULT_ENGINE;
        if ((ENGINES as readonly unknown[]).includes(engine)) opts.onCreated!(id, create, engine as Engine);
      }
      return send(m.type === "error" ? codexErrorOf(m, () => opts.sideName?.(id) ?? sides.list().find((s) => s.id === id)?.label ?? id) : m.type === "reply" && kind.startsWith("codex.") ? codexReply(m, kind) : m);
    }
    if (m.type === "event") {
      const owner = sides.sessionSide.get(m.sessionId);
      if (owner !== id) return;
      // /clear: the owner hands the live query to a new session, announced on the old one.
      if (m.part.type === "session_cleared" && !(await claimSession(id, m.part.sessionId))) return;
      noteRequest(id, m.part as never);
      return send(m);
    }
    // Plan usage is the local accounts'; a side's would overwrite it.
    if (m.type === "plan_usage" || m.type === "account_usage") return;
    // The login of an Engine and its limits are of one machine. Under other types: a page that knows no `side` would show them as the Hub's.
    if (m.type === "engine_usage") {
      const usage = usageOf(m.usage);
      return m.engine === "codex" && usage !== undefined ? send({ type: "side.engine_usage", side: id, engine: m.engine, usage }) : undefined;
    }
    if (m.type === "codex.account") return send({ type: "side.codex.account", side: id, ...accountResultOf(m) });
    // Of a Side of that Side.
    if (m.type === "side.engine_usage" || m.type === "side.codex.account") return;
    // The browser's connection has the Hub's identity and epoch (GH-771); a side's hello would replace it.
    if (m.type === "daemon_hello") return;
    // The Hub's own client (side-schedules.ts) tells the browsers, after it has read the new list.
    if (m.type === "schedule.changed") return;
    // Only the Hub's own client (side-workers.ts) takes these.
    if (m.type === "peer.request") return;
    // The Side's whole settings never reach the browser (they would replace the Hub's): its Back marks and Discussions join the Hub's view.
    if (m.type === "settings_changed") return sides.setRecords(id, m.settings);
    // A side deletes its own sessions from the list only.
    if (m.type === "sessions.changed" && m.deleted !== undefined && sides.sessionSide.get(m.deleted) !== id) return send({ type: "sessions.changed" });
    // Its `resubscribe` may name its own sessions only.
    if (m.type === "sessions.changed" && m.resubscribe !== undefined) {
      const own = Array.isArray(m.resubscribe) ? m.resubscribe.filter((sid) => sides.sessionSide.get(sid) === id) : [];
      return send({ ...m, resubscribe: own.length ? own : undefined });
    }
    send(m);
  };
  const router: Router = {
    attach(id) {
      if (conns.has(id)) return;
      // Messages of one side are handled in order.
      let tail: Promise<unknown> = Promise.resolve();
      const c = sides.open(id, (m) => void (tail = tail.then(() => onSide(id, m)).catch((e) => console.error(`side ${id}: ${(e as Error).message}`))));
      if (!c) return;
      forwarded.set(id, new Map());
      conns.set(id, c);
      void (async () => {
        if (sides.attachStarted(id)) await syncSettings(id);
        const r = await sideCall(id, { type: "settings.get", reqId: "" } as ClientMessage);
        if (r.type === "reply") sides.setRecords(id, (r.result as SettingsResult).settings);
      })().catch((e) => console.error(`side ${id}: settings sync failed: ${(e as Error).message}`));
      // Its projects and sessions join the list.
      const resubscribe = [...followed].filter(([, side]) => side === id).map(([sid]) => sid);
      send({ type: "sessions.changed", ...(resubscribe.length && { resubscribe }) });
    },
    detach(id) {
      if (!conns.delete(id)) return;
      forwarded.delete(id);
      for (const key of creates.keys()) if (key.startsWith(`${id}\0`)) creates.delete(key);
      // A call the side can no longer answer ends with side_not_ready (a GET /media waiting for a piece ends).
      for (const [reqId, pend] of pending) if (pend.id === id) pend.settle({ type: "error", reqId, code: "side_not_ready", message: `${id} stopped` });
      send({ type: "sessions.changed" });
    },
  };

  /** A side's answer to `msg`; an error answer when the side is gone. */
  const sideCall = (id: string, msg: ClientMessage, timeoutMs?: number) =>
    new Promise<ServerMessage>((resolve) => {
      const c = conns.get(id);
      if (!c) return resolve({ type: "error", reqId: msg.reqId, code: "side_not_ready", message: `${id} is not running` });
      const reqId = `hub:${nextReq++}`;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (m: ServerMessage) => {
        clearTimeout(timer);
        own.delete(reqId);
        pending.delete(reqId);
        resolve({ ...m, reqId: msg.reqId } as ServerMessage);
      };
      own.set(reqId, settle);
      pending.set(reqId, { id, settle, type: msg.type });
      if (timeoutMs) timer = setTimeout(() => settle({ type: "error", reqId, code: "side_timeout", message: `${id} did not answer in ${timeoutMs} ms` }), timeoutMs);
      c.send({ ...msg, reqId } as ClientMessage);
    });
  const call = (id: string, msg: ClientMessage) => (id === LOCAL_SIDE ? opts.localCall(msg) : sideCall(id, msg));
  const forward = (id: string, msg: ClientMessage) => {
    if (msg.type === "session.subscribe") followed.set(msg.sessionId, id);
    else if (msg.type === "session.unsubscribe") followed.delete(msg.sessionId);
    const c = conns.get(id);
    if (!c) return send({ type: "error", reqId: msg.reqId, code: "side_not_ready", message: `${sideNotRunning(sides.list().find((s) => s.id === id)?.label ?? id)} Open it in the project picker to start it.` });
    forwarded.get(id)?.set(msg.reqId, msg.type);
    if (msg.type === "session.create" && opts.onCreated) creates.set(`${id}\0${msg.reqId}`, msg);
    c.send(msg);
  };
  const all = () => [LOCAL_SIDE, ...conns.keys()];
  sides.addRouter(router);
  sides.ready().forEach((id) => router.attach(id));

  /** Bumped by each `git.commitMessage` and its cancel: one that still waits for `commitRefusal` is over then. */
  let commitGen = 0;
  /**
   * Why a Side may not write this commit message. It uses the Engine of its own settings. Those can differ from the Hub's: an older Side does not get the choice of Codex, a sync
   * can be late or fail, and a Side that its user started has its own. Then the code would go to, or not to, Codex against the choice. A Worktree uses the entry of its main
   * checkout: only the Side knows that one. In doubt refused.
   */
  async function commitRefusal(id: string, { cwd, project }: Extract<ClientMessage, { type: "git.commitMessage" }>): Promise<string | undefined> {
    const at = project ?? cwd;
    const timeoutMs = opts.lookupTimeoutMs ?? LOOKUP_TIMEOUT_MS;
    const get = { type: "settings.get", reqId: "" } as ClientMessage;
    const settingsIn = (r: ServerMessage) => (r.type === "reply" ? (r.result as Partial<SettingsResult> | null)?.settings : undefined);
    const [hub, side] = (await Promise.all([opts.localCall(get), sideCall(id, get, timeoutMs)])).map(settingsIn);
    if (!hub?.git) return "The settings cannot be read, so the engine for commit messages is not known. Try again.";
    const choices = (s: typeof side, key: string) => {
      const own = new Map(Object.entries(s?.projects?.overrides?.[key] ?? {}));
      const isCodex = (folder: string) => (own.get(folder)?.commitMessage?.engine ?? s?.git?.commitMessageEngine) === "codex";
      const all = s?.git?.commitMessageEngine === "codex";
      /** Only the folder's own entry, or the one of its main checkout, tells. */
      return { isCodex, has: (folder: string) => own.has(folder), unclear: !own.has(at) && [...own.keys()].some((f) => isCodex(f) !== all) };
    };
    const here = choices(hub, id);
    const there = choices(side, LOCAL_SIDE);
    let [wanted, used] = [here.isCodex(at), there.isCodex(at)];
    if (here.unclear || there.unclear) {
      const l = await sideCall(id, { type: "session.list", reqId: "" } as ClientMessage, timeoutMs);
      const rows = Object.entries((l.type === "reply" ? (l.result as { worktrees?: Record<string, Worktree[]> } | null)?.worktrees : undefined) ?? {}).filter(([p, w]) => p === at || w.some((x) => x.path === at));
      const main = rows[0]?.[1].find((w) => w.main)?.path;
      if (main === undefined) return `Codex is chosen for a project in ${kindName(id)}, and claude-ui cannot tell if this folder belongs to it. Choose the engine for this folder in its project settings.`;
      // The Projects of the same repository count too: one can be a link to the main checkout.
      if (here.unclear) wanted = here.isCodex(main) || rows.some(([p]) => here.has(p) && here.isCodex(p));
      if (there.unclear) used = there.isCodex(main);
    }
    if (wanted && !knowsCodexCommit(side)) return `Codex cannot write commit messages in ${kindName(id)}. Choose another engine for this project in its settings.`;
    if (wanted === used) return undefined;
    return `The settings of Claude UI in ${kindName(id)} name ${wanted ? "another engine than Codex" : "Codex"} for this commit message, not the engine chosen here. Try again in a moment. If you started Claude UI there yourself, choose the same engine there.`;
  }
  /** The hub's app settings (but its launcher options, its Claude account and other Sides' project overrides) on a Hub it started: a coordinator there gets the same orchestration settings. */
  async function syncSettings(id: string, result?: SettingsResult) {
    if (!result?.settings) {
      const r = await opts.localCall({ type: "settings.get", reqId: "" } as ClientMessage);
      if (r.type !== "reply") return;
      result = r.result as SettingsResult;
    }
    const { settings } = result;
    const codexOn = opts.codexOn ?? (() => false);
    // The Side's own settings: its `labels.sides` map is merged (a patch replaces the map) and a Hub value an older sync wrote there is cleaned up once.
    const cur = await sideCall(id, { type: "settings.get", reqId: "" } as ClientMessage, 10_000);
    const own = cur?.type === "reply" ? (cur.result as SettingsResult | null)?.settings : undefined;
    const patch = sideSettings(settings, id, own?.labels && own.app ? own : undefined, codexOn());
    const r = await sideCall(id, { type: "settings.set", patch, reqId: "" } as ClientMessage);
    // A Codex session or a plugin download runs there, so Codex cannot go off yet: the rest goes now, the switch once that has ended.
    if (r.type === "error" && r.code === "codex_busy") {
      const { codex: _codex, ...rest } = patch;
      await sideCall(id, { type: "settings.set", patch: rest, reqId: "" } as ClientMessage);
      sides.retryCodex(id, codexOn);
    }
    // A Side of an older version refuses the whole patch for the unknown section: send the rest.
    if (r.type === "error" && /unknown setting projects/.test(r.message)) {
      const { projects: _projects, ...rest } = patch;
      await sideCall(id, { type: "settings.set", patch: rest, reqId: "" } as ClientMessage);
    }
  }

  /**
   * Session rows of each side's list that the side may own (GH-279, GH-321): an unowned ID two or more sides list in one round is
   * contested; local and foreign IDs are left out. A side that fails its list leaves it out; its state shows in `sides`.
   */
  async function claimListed(answers: (readonly [string, ServerMessage])[], localIds: Set<string>): Promise<Map<string, ListLike>> {
    // The scan starts on the first ID that needs a check, once: a list whose side IDs are all claimed already does not scan.
    let scan: Promise<Set<string> | undefined> | undefined;
    const isLocal = async (sid: string) => {
      if (!opts.localSessionIds) return opts.isLocalSession(sid);
      const ids = await (scan ??= opts.localSessionIds().catch(() => undefined));
      return ids ? ids.has(sid) : opts.isLocalSession(sid);
    };
    const valid = answers.filter((x): x is readonly [string, Extract<ServerMessage, { type: "reply" }>] => x[1].type === "reply" && Array.isArray((x[1].result as ListLike | null)?.sessions));
    // Rows without a string id are dropped: a Side's answer is not trusted (GH-331).
    for (const [, a] of valid) (a.result as ListLike).sessions = (a.result as ListLike).sessions.filter((s: unknown) => typeof (s as { id?: unknown } | null)?.id === "string");
    const listedBy = new Map<string, string[]>();
    for (const [id, a] of valid) for (const sid of new Set((a.result as ListLike).sessions.map((s) => s.id))) if (!localIds.has(sid) && !sides.sessionSide.has(sid)) listedBy.set(sid, [...(listedBy.get(sid) ?? []), id]);
    // A local ID is never contested (a shared ~/.claude): each side's row is left out as a clash below (GH-328).
    for (const [sid, ids] of listedBy) if (ids.length > 1 && !(await isLocal(sid))) sides.contest(sid, ids);
    const out = new Map<string, ListLike>();
    for (const [id, a] of valid) {
      const r = a.result as ListLike;
      // A side lists its own sessions only: not an ID the local daemon lists or has, nor one of another side.
      const owned = await Promise.all(r.sessions.map(async (s) => (localIds.has(s.id) ? (sides.clash(id, s.id), false) : await claimSession(id, s.id, isLocal))));
      r.sessions = r.sessions.filter((_, i) => owned[i]);
      out.set(id, r);
    }
    return out;
  }
  /** Session IDs side `id` has (see `sessionIdsOf`). */
  const idsOf = (id: string) => sessionIdsOf((m, t) => sideCall(id, m, t), opts.lookupTimeoutMs ?? LOOKUP_TIMEOUT_MS);
  let round: Promise<Map<string, Set<string>>> | undefined;
  /** Every side's session IDs; one round at a time, shared by concurrent lookups. */
  const idsRound = () => (round ??= Promise.all([...conns.keys()].map(async (id) => [id, await idsOf(id)] as const)).then((e) => new Map(e)).finally(() => (round = undefined)));
  /** Finds the side of an unlisted session ID without sending it to any side (GH-328): one side having it gets it, two or more contest it. */
  async function lookUp(sessionId: string) {
    const by = await idsRound();
    if (sides.sessionSide.has(sessionId) || sides.contested.has(sessionId)) return;
    const having = [...by].filter(([, ids]) => ids.has(sessionId)).map(([id]) => id);
    if (having.length > 1) sides.contest(sessionId, having);
    else if (having.length === 1) await claimSession(having[0]!, sessionId);
  }

  /** The side a message goes to, by the one rule of its routing class (side-routes.ts). An explicit `side` wins in the forwardable classes. */
  async function target(msg: Msg, by: Extract<Route, { onSide?: unknown }>["by"]): Promise<string | null> {
    if (typeof msg.side === "string" && (msg.side === LOCAL_SIDE || sides.has(msg.side))) return msg.side;
    switch (by) {
      case "named":
        return LOCAL_SIDE;
      case "session":
        return typeof msg.sessionId === "string" ? sessionTarget(msg.sessionId) : LOCAL_SIDE;
      case "sessionOrPath":
        return typeof msg.sessionId === "string" ? sessionTarget(msg.sessionId) : (sides.pathSide(msg.cwd ?? msg.path) ?? LOCAL_SIDE);
      case "path":
        return sides.pathSide(msg.cwd ?? msg.path) ?? LOCAL_SIDE;
      case "terminal":
        return (typeof msg.terminalId === "string" ? sides.terminalSide.get(msg.terminalId) : undefined) ?? LOCAL_SIDE;
    }
  }
  /** The owner of a session ID; null when contested. */
  async function sessionTarget(sessionId: string): Promise<string | null> {
    const known = sides.sessionSide.get(sessionId);
    if (known) return known;
    if (sides.contested.has(sessionId) && !(await opts.isLocalSession(sessionId))) return null;
    if (conns.size && !(await opts.isLocalSession(sessionId))) {
      // A link or notification to a side session this connection has not listed yet: ask every side for its session IDs, never send the ID to one (GH-328).
      await lookUp(sessionId);
      const owner = sides.sessionSide.get(sessionId);
      if (owner) return owner;
      if (sides.contested.has(sessionId)) return null;
    }
    return LOCAL_SIDE;
  }

  async function mergedList(msg: ClientMessage): Promise<ServerMessage> {
    void sides.refresh();
    // The versions are the hub's: each side and the local daemon answer the whole list.
    const { since, ...whole } = msg as ClientMessage & { since?: unknown };
    const answers = await Promise.all(all().map(async (id) => [id, await call(id, whole as ClientMessage)] as const));
    const local = answers[0]![1];
    if (local.type !== "reply") return local;
    const merged = { ...(local.result as ListLike & object) } as ListLike & Record<string, unknown>;
    const cwdSides: Record<string, string> = {};
    const docker = sides.docker();
    // A POSIX hub: local cwds are marked first, so a side never claims one of them or a parent or sub-folder (GH-320).
    if (sides.posixLocal) {
      const l = local.result as ListLike;
      for (const p of [...l.sessions.map((s) => s.cwd), ...l.projects, ...l.recentProjects.map((x) => x.cwd), ...Object.values(l.worktrees ?? {}).flatMap((w) => w.map((x) => x.path))]) sides.markLocal(p);
    }
    // A saved side that is not ready keeps its last projects and sessions (not live) in the list, owned by that side.
    const cached = sides.cached().filter(([id]) => !conns.has(id)) as [string, ListLike][];
    const cachedIds = new Set(cached.map(([id]) => id));
    const stale = cached.map(([id, l]) => [id, { type: "reply", reqId: msg.reqId, result: { ...l, sessions: l.sessions.map((s) => ({ ...s, live: false, state: "closed" })) } }] as const);
    const lists = await claimListed([...answers.slice(1), ...stale], new Set((local.result as ListLike).sessions.map((s) => s.id)));
    const perSide = [(local.result as ListLike).projects];
    for (const [id, r] of lists) if (!cachedIds.has(id)) sides.remember(id, r);
    const sideEngines: Record<string, unknown[]> = {};
    for (const [id, r] of lists) {
      if (r.engines) sideEngines[id] = r.engines;
      for (const p of [...r.sessions.map((s) => s.cwd), ...r.projects, ...r.recentProjects.map((x) => x.cwd), ...Object.values(r.worktrees ?? {}).flatMap((w) => w.map((x) => x.path))]) if (sides.claimCwd(id, p)) cwdSides[p] = id;
      merged.worktrees = { ...merged.worktrees, ...r.worktrees };
      merged.origins = { ...merged.origins, ...r.origins };
      merged.sessions = [...merged.sessions, ...r.sessions];
      merged.projects = [...merged.projects, ...r.projects];
      perSide.push(r.projects);
      merged.recentProjects = [...merged.recentProjects, ...r.recentProjects];
    }
    // Newest activity first across sides, as each side orders its own.
    const newest = new Map<string, number>();
    for (const s of merged.sessions) newest.set(s.cwd, Math.max(newest.get(s.cwd) ?? 0, s.lastActivity));
    // Each side's own order stays (it counts when a project was added, a session-less project too): a key never rises down a side's list.
    // shortcut: session-less projects above a side's first session go first only on the local side (the router cannot see other sides' added times), #672.
    const order = perSide.flatMap((ps, side) => {
      let key: number | undefined;
      return ps.map((p) => {
        const t = newest.get(p);
        if (t !== undefined) key = Math.min(key ?? t, t);
        return [p, key ?? (side ? -1 : Infinity)] as const;
      });
    });
    merged.projects = order.map((x, i) => [...x, i] as const).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([p]) => p);
    merged.sessions.sort((a, b) => b.lastActivity - a.lastActivity);
    merged.recentProjects.sort((a, b) => b.lastActivity - a.lastActivity);
    const result = { ...merged, sides: sides.list(), ...(docker && { docker }), ...(sides.sshAvailable && { ssh: true as const }), cwdSides, ...(Object.keys(sideEngines).length && { sideEngines }) };
    return { type: "reply", reqId: msg.reqId, result: opts.encodeList && typeof since === "string" ? opts.encodeList(result, since) : result };
  }

  type Msg = ClientMessage & Record<string, unknown>;
  /** Hub-class types the router answers itself (the rest of the `hub` class goes to `opts.local`). */
  async function settingsChange(msg: Msg) {
    const r = await opts.localCall(msg);
    send(r);
    if (r.type === "reply") for (const id of conns.keys()) if (sides.attachStarted(id)) void syncSettings(id, r.result as SettingsResult);
  }
  const hubOwn: { [T in ClientMessage["type"]]?: (msg: Msg) => Promise<unknown> } = {
    "side.start": async (msg) => {
      if (typeof msg.side !== "string" || !sides.has(msg.side)) return send({ type: "error", reqId: msg.reqId, code: "unknown_side", message: `unknown side ${String(msg.side)}` });
      if (msg.setup !== undefined && msg.setup !== "never" && msg.setup !== "needed" && msg.setup !== "force") return send({ type: "error", reqId: msg.reqId, code: "bad_request", message: "setup must be never, needed or force" });
      try {
        await sides.start(msg.side, msg.setup);
        router.attach(msg.side);
        return send({ type: "reply", reqId: msg.reqId, result: {} });
      } catch (e) {
        return send({ type: "error", reqId: msg.reqId, code: "side_failed", message: (e as Error).message });
      }
    },
    "side.updateRemote": async (msg) => {
      if (typeof msg.side !== "string" || !sides.has(msg.side)) return send({ type: "error", reqId: msg.reqId, code: "unknown_side", message: `unknown side ${String(msg.side)}` });
      try {
        await sides.updateRemote(msg.side);
        return send({ type: "reply", reqId: msg.reqId, result: {} });
      } catch (e) {
        return send({ type: "error", reqId: msg.reqId, code: (e as Error).message === "nothing to update" ? "bad_request" : "side_failed", message: (e as Error).message });
      }
    },
    "side.prefs": async (msg) => {
      if (typeof msg.side !== "string" || msg.side === LOCAL_SIDE || !sides.list().some((s) => s.id === msg.side)) return send({ type: "error", reqId: msg.reqId, code: "unknown_side", message: `unknown side ${String(msg.side)}` });
      const ok = (v: unknown) => v === undefined || typeof v === "boolean";
      // GH-1078: `graceMinutes` of an older browser is accepted and ignored (the Grace period is SIDE_GRACE_MINUTES).
      const graceOnly = msg.start === undefined && msg.update === undefined && (msg as { graceMinutes?: unknown }).graceMinutes !== undefined;
      if (graceOnly) return send({ type: "reply", reqId: msg.reqId, result: {} });
      if (!ok(msg.start) || !ok(msg.update) || (msg.start === undefined && msg.update === undefined)) return send({ type: "error", reqId: msg.reqId, code: "bad_request", message: "start and update must be booleans, at least one" });
      sides.prefs(msg.side, { start: msg.start as boolean | undefined, update: msg.update as boolean | undefined });
      return send({ type: "reply", reqId: msg.reqId, result: {} });
    },
    "ssh.add": async (msg) => {
      if (typeof msg.command !== "string" || (msg.alias !== undefined && typeof msg.alias !== "string")) return send({ type: "error", reqId: msg.reqId, code: "bad_request", message: "command must be a string and alias a string" });
      try {
        return send({ type: "reply", reqId: msg.reqId, result: { side: await sides.addSshHost(msg.command, msg.alias) } satisfies SshAddResult });
      } catch (e) {
        return send({ type: "error", reqId: msg.reqId, code: "bad_request", message: (e as Error).message });
      }
    },
    "side.check": async (msg) => {
      // Read-only and the hub's own: never forwarded to a side.
      if (typeof msg.side !== "string" || !sides.has(msg.side)) return send({ type: "error", reqId: msg.reqId, code: "unknown_side", message: `unknown side ${String(msg.side)}` });
      return send({ type: "reply", reqId: msg.reqId, result: await sides.check(msg.side) });
    },
    // A change of one Project (`settings.project`) syncs like a whole patch: each Side gets its own entries from the Hub's merged settings.
    "settings.set": settingsChange,
    "settings.project": settingsChange,
  };

  /** `fanOut` class: the router splits the message over the Hub and every ready side. */
  async function fanOut(msg: Msg) {
    switch (msg.type) {
      case "session.list":
        return send(await mergedList(msg));
      case "schedule.list":
        if (msg.side === LOCAL_SIDE || !opts.schedules) return opts.local(msg);
        return send({ type: "reply", reqId: msg.reqId, result: await opts.schedules.list() });
      case "push.focus":
        // Each side suppresses pushes for the sessions shown here that it owns, and learns no other ID.
        for (const id of conns.keys()) {
          const mine = (x: unknown) => typeof x === "string" && sides.sessionSide.get(x) === id;
          const { sessionId, covered, ...rest } = msg as { sessionId?: unknown; covered?: unknown };
          void sideCall(id, { ...rest, ...(mine(sessionId) && { sessionId }), ...(Array.isArray(covered) && { covered: covered.filter(mine) }) } as ClientMessage);
        }
        return opts.local(msg);
      case "fs.watch": {
        if (!Array.isArray(msg.paths)) return opts.local(msg);
        const by = new Map<string, string[]>(all().map((id) => [id, []]));
        for (const p of msg.paths as unknown[]) by.get(sides.pathSide(p) ?? LOCAL_SIDE)?.push(p as string);
        const answers = await Promise.all([...by].map(([id, paths]) => call(id, { ...msg, paths } as ClientMessage)));
        const watching = answers.flatMap((a) => (a.type === "reply" ? ((a.result as { watching?: string[] }).watching ?? []) : []));
        return send({ type: "reply", reqId: msg.reqId, result: { watching } });
      }
    }
  }

  async function handle(msg: Msg) {
    const route = routeOf(msg.type);
    switch (route.by) {
      case "hub": {
        const own = typeof msg.type === "string" && Object.hasOwn(hubOwn, msg.type) ? hubOwn[msg.type as ClientMessage["type"]] : undefined;
        return own ? own(msg) : opts.local(msg);
      }
      case "fanOut":
        return fanOut(msg);
      case "task": {
        const { task, taskId } = msg as { task?: { cwd?: unknown }; taskId?: unknown };
        const id =
          msg.side !== undefined
            ? msg.side
            : msg.type === "schedule.create"
              ? (sides.pathSide(task?.cwd) ?? LOCAL_SIDE)
              : ((typeof taskId === "string" ? opts.schedules?.ownerOf(taskId) : undefined) ?? LOCAL_SIDE);
        if (id === LOCAL_SIDE) return opts.local(msg);
        const no = typeof id === "string" && opts.schedules ? opts.schedules.refuse(id) : { code: "unknown_side", message: `unknown side ${String(id)}` };
        if (no) return send({ type: "error", reqId: msg.reqId, ...no });
        return forward(id as string, { ...msg, side: LOCAL_SIDE } as ClientMessage);
      }
      case "request": {
        // Only the side that raised the request gets the answer; a request no side raised is the local daemon's.
        const owner = typeof msg.requestId === "string" ? requestSide.get(msg.requestId) : undefined;
        const answer = await call(owner && conns.has(owner) ? owner : LOCAL_SIDE, msg);
        if (answer.type === "reply" && typeof msg.requestId === "string") forgetRequest(msg.requestId);
        return send(answer);
      }
      default: {
        const id = await target(msg, route.by);
        if (id === null) return send(sideConflict(msg.reqId));
        if (id === LOCAL_SIDE) {
          // The folder the local daemon opened is local at once, before the next list (GH-320).
          if ((msg.type === "project.open" || msg.type === "project.create" || msg.type === "project.clone") && sides.posixLocal) {
            const r = await opts.localCall(msg);
            if (r.type === "reply") sides.markLocal((r.result as { cwd?: unknown } | null)?.cwd);
            return send(r);
          }
          return opts.local(msg);
        }
        const { side: _side, ...rest } = msg;
        switch (route.onSide ?? "forward") {
          case "unsupported":
            return send({ type: "error", reqId: msg.reqId, code: "side_unsupported", message: `Preview is not available for sessions in ${kindName(id)}` });
          case "media":
            if (!opts.media) return send({ type: "error", reqId: msg.reqId, code: "side_unsupported", message: `Preview is not available for files in ${kindName(id)}` });
            return send(await opts.media(id, rest as Extract<ClientMessage, { type: "fs.media" }>, (m) => sideCall(id, m, opts.mediaTimeoutMs ?? MEDIA_PIECE_TIMEOUT_MS)));
          case "page":
            if (!opts.page) return send({ type: "error", reqId: msg.reqId, code: "side_unsupported", message: `Preview is not available for sessions in ${kindName(id)}` });
            return send(await opts.page(id, rest as ClientMessage, (m) => sideCall(id, m, opts.mediaTimeoutMs ?? MEDIA_PIECE_TIMEOUT_MS)));
          case "signIn":
            if (!opts.signIn) return forward(id, rest as ClientMessage);
            return send(await opts.signIn(id, rest as Extract<ClientMessage, { type: "mcp.authenticate" }>, (m) => sideCall(id, m)));
          case "wslApp":
            // GH-646: the custom editor command is the Hub's own setting; a Side has none.
            if (kindOf(id) === "wsl" && msg.with !== "custom") {
              return forward(id, rest as ClientMessage);
            }
            return send({ type: "error", reqId: msg.reqId, code: "side_unsupported", message: `Opening in an app is not available for files in ${kindName(id)}` });
          case "forward":
            if (msg.type === "git.commitMessageCancel") commitGen++;
            if (msg.type === "git.commitMessage") {
              const gen = ++commitGen;
              const why = await commitRefusal(id, msg);
              if (gen !== commitGen) return send({ type: "error", reqId: msg.reqId, code: "cancelled", message: "cancelled" });
              if (why) return send({ type: "error", reqId: msg.reqId, code: "side_unsupported", message: why });
            }
            return forward(id, rest as ClientMessage);
        }
      }
    }
  }

  return {
    handle,
    close() {
      sides.removeRouter(router);
      // Calls waiting for a side end now (not after their timeout).
      for (const [reqId, pend] of pending) pend.settle({ type: "error", reqId, code: "side_not_ready", message: "connection closed" });
      conns.forEach((c) => c.close());
      conns.clear();
      own.clear();
    },
  };
}

/** A WebSocket stand-in for one virtual connection of a side: what the daemon's connection handler uses. */
export class SideSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  constructor(private out: (data: string) => void, private backlog: () => number) {
    super();
  }
  get bufferedAmount() {
    return this.backlog();
  }
  send(data: string) {
    if (this.readyState === this.OPEN) this.out(data);
  }
  close() {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    this.emit("close");
  }
  /** The daemon's keep-alive ping: the pipe to the hub is the liveness signal (the side ends when it goes away), so answer at once. */
  ping() {
    queueMicrotask(() => {
      if (this.readyState === this.OPEN) this.emit("pong");
    });
  }
  terminate() {
    this.close();
  }
}

/**
 * The pipe of one attaching Hub (ADR 0009): serves virtual connections from `input` through `accept` (the daemon's connection handler) and
 * writes their messages to `output`. `ready` goes into the first frame (schema range, version, build, who started this Hub).
 * `heartbeatMs`: a `{"hb":1}` frame both ways every period; no frame from the other end for 3 periods ends the pipe.
 */
export function runSide(opts: { ready?: { schema: Schema; version: string; build?: string; startedBy?: "attach" }; input: Readable; output: Writable; accept: (ws: SideSocket) => void; onEnd?: () => void; git?: GitRunner; heartbeatMs?: number; /** The attaching Hub's Grace period (`{"grace":ms}`, sent on attach). */ onGrace?: (ms: number) => void }) {
  const sockets = new Map<number, SideSocket>();
  let ended = false;
  let beat: ReturnType<typeof setInterval> | undefined;
  let seen = Date.now();
  const write = (s: string) => void (!ended && opts.output.write(s + "\n"));
  /** The pipe is over (EOF, error or missed heartbeats): its virtual connections close like a closed browser tab; sessions and terminals live on. */
  const end = () => {
    if (ended) return;
    ended = true;
    clearInterval(beat);
    sockets.forEach((s) => s.close());
    opts.input.destroy();
    opts.output.end();
    opts.onEnd?.();
  };
  lines(opts.input, (line) => {
    let f: { c?: number; o?: unknown; m?: unknown; x?: unknown; g?: number; git?: GitRunOptions; hb?: unknown; grace?: unknown; hello?: unknown };
    try {
      f = JSON.parse(line);
    } catch {
      return;
    }
    if (!f) return;
    seen = Date.now();
    if (f.hb) return;
    // The attach server consumed the `hello` line.
    if (f.hello) return;
    if (typeof f.grace === "number" && f.grace > 0) return opts.onGrace?.(f.grace);
    if (typeof f.g === "number" && f.git) {
      const g = f.g;
      const answer = (a: object) => write(JSON.stringify({ g, ...a }));
      if (!opts.git) return answer({ out: "", err: "", error: { message: "no git" } });
      // The side's own GIT_* (a login profile may set GIT_DIR, GIT_WORK_TREE ...) is dropped, whatever it is: git gets the hub's env only,
      // like the wsl.exe path (fixed list, `wslExeEnv`). The hub sends every GIT_* variable it wants (the repository pin included).
      opts.git({ ...f.git, env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), ...f.git.env, ...(f.git.env.WSLENV && { WSLENV: [f.git.env.WSLENV, process.env.WSLENV].filter(Boolean).join(":") }) } }).then(
        (r) => answer({ out: r.stdout.toString("base64"), err: r.stderr }),
        (e: Error & { stdout?: Buffer; stderr?: string; code?: string | number; killed?: boolean; signal?: string }) => answer({ out: (e.stdout ?? Buffer.alloc(0)).toString("base64"), err: e.stderr ?? "", error: { message: e.message, code: e.code, killed: !!e.killed, signal: e.signal } }),
      );
      return;
    }
    if (typeof f.c !== "number") return;
    const c = f.c;
    if (f.o) {
      const ws = new SideSocket(
        (data) => write(`{"c":${c},"m":${data}}`),
        () => (opts.output as Writable & { writableLength?: number }).writableLength ?? 0,
      );
      sockets.set(c, ws);
      opts.accept(ws);
    } else if (f.x) {
      sockets.get(c)?.close();
      sockets.delete(c);
    } else if (f.m !== undefined) sockets.get(c)?.emit("message", JSON.stringify(f.m));
  });
  opts.input.on("end", end);
  if (opts.heartbeatMs) {
    const ms = opts.heartbeatMs;
    beat = setInterval(() => (Date.now() - seen >= 3 * ms ? end() : write('{"hb":1}')), ms);
    beat.unref();
  }
  // killTree: this side ends a timed-out git's process group; an older side that did not restart sends none (the hub refuses remote git to it).
  write(JSON.stringify({ ready: true, killTree: true, ...(opts.heartbeatMs && { hb: true }), ...opts.ready }));
  return {
    push: (p: PushPayload) => write(JSON.stringify({ push: p })),
    running: (on: boolean) => write(JSON.stringify({ running: on })),
    end,
  };
}
