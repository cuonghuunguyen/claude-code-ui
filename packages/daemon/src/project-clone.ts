// New project and Clone repository (docs/spec.md "Projects"): URL checks, git's progress lines, and the clone process.
import { spawn } from "node:child_process";
import { AUTH_FAILURE, AUTH_HINT, HARDEN, localRemotePath, redactUrls, tidy } from "./git-remote.ts";
import { BATCH_SSH, killProcessTree, trackTree, untrackTree } from "./git-runner.ts";

export type CloneProgress = { line: string; phase?: string; percent?: number };
export type CloneFailure = { code: "auth_failed" | "git_failed" | "cancelled"; message: string };
export type CloneRun = (o: { parent: string; url: string; name: string; onProgress: (p: CloneProgress) => void; signal: AbortSignal }) => Promise<CloneFailure | undefined>;

const MAX_URL = 2000;
const MAX_ERROR = 4000;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const SCHEMES = /^(https?|ssh|git):\/\/[^\s/]/i;
const SCP_LIKE = /^[^\s/\\:@-][^\s/\\:@]*@[^\s/\\:@]+:[^\s]/;

/** Why `url` is refused, undefined when it can be cloned. A local path or `file://` URL counts only inside the roots (`allowed`); no helper transport (`ext::`, `fd::`), no option-like text. */
export function cloneUrlError(url: unknown, parent: string, allowed: (p: string) => boolean): string | undefined {
  if (typeof url !== "string" || !url.trim()) return "Enter a repository URL.";
  const u = url.trim();
  if (u.length > MAX_URL) return "The URL is too long.";
  if (CONTROL.test(u)) return "The URL has control characters.";
  if (u.startsWith("-")) return "The URL cannot start with a dash.";
  if (/^[a-z][a-z0-9+.-]*::/i.test(u)) return "This transport is not supported.";
  if (SCHEMES.test(u) || SCP_LIKE.test(u)) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && !/^file:\/\//i.test(u)) return "Use an https, ssh or git URL.";
  const p = localRemotePath(u, parent);
  if (p === undefined) return "Use an https, ssh or git URL.";
  return p !== "" && allowed(p) ? undefined : "A local repository must be inside the allowed folders.";
}

/** The last progress line of a stderr chunk (git rewrites its line with `\r`) and, when it reads `Phase: NN%`, the phase and percent. */
export function parseProgress(chunk: string): CloneProgress | undefined {
  const line = chunk.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean).pop();
  if (!line) return undefined;
  const m = /^([A-Za-z][\w ]*?):\s+(\d+)%/.exec(line);
  return { line: redactUrls(line), ...(m && { phase: m[1], percent: Number(m[2]) }) };
}

/**
 * Env of `git init` and `git clone` in a folder that is not a repository yet: no prompt of any kind (credentials from the user's helpers and ssh-agent only),
 * and none of the repository pin (`GIT_DIR`, `GIT_WORK_TREE`, ...) the other git calls get: a parent inside a repository must not make the new one part of it.
 */
export function newRepoEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", GCM_INTERACTIVE: "never" };
  for (const k of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_CEILING_DIRECTORIES"]) delete env[k];
  if (!(env.GIT_SSH_COMMAND || env.GIT_SSH)) env.GIT_SSH_COMMAND = BATCH_SSH;
  return env;
}

/** Clones in `parent`: own process (the git worker thread cannot stream), its own process group, killed by `signal`. Resolves undefined on success. */
export const runClone: CloneRun = async ({ parent, url, name, onProgress, signal }) => {
  if (signal.aborted) return { code: "cancelled", message: "cancelled" };
  const env = newRepoEnv();
  return new Promise((done) => {
    const child = spawn("git", [...HARDEN, "clone", "--progress", "--", url.trim(), name], { cwd: parent, env, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe"] });
    const pid = child.pid;
    trackTree(pid);
    let err = "";
    let last = 0;
    let pending: CloneProgress | undefined;
    let timer: NodeJS.Timeout | undefined;
    const flush = () => {
      timer = undefined;
      if (pending) onProgress(pending), (last = Date.now()), (pending = undefined);
    };
    child.stderr.on("data", (b: Buffer) => {
      const text = b.toString("utf8");
      err = (err + text).slice(-16_000);
      const p = parseProgress(text);
      if (!p) return;
      pending = p;
      // At most 5 messages a second: the newest line goes out when the gap has passed.
      const wait = 200 - (Date.now() - last);
      if (wait <= 0) flush();
      else timer ??= setTimeout(flush, wait);
    });
    const onAbort = () => pid && killProcessTree(pid);
    signal.addEventListener("abort", onAbort, { once: true });
    let finished = false;
    const finish = (r: CloneFailure | undefined) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      flush();
      signal.removeEventListener("abort", onAbort);
      untrackTree(pid);
      done(r);
    };
    child.on("error", (e) => finish({ code: "git_failed", message: tidy(e.message, MAX_ERROR) }));
    child.on("close", (code) => {
      if (signal.aborted) return finish({ code: "cancelled", message: "cancelled" });
      if (code === 0) return finish(undefined);
      const text = tidy(err, MAX_ERROR) || `git clone failed (${code})`;
      finish(AUTH_FAILURE.test(text) ? { code: "auth_failed", message: `${text}\n${AUTH_HINT}` } : { code: "git_failed", message: text });
    });
  });
};
