// Continue on another Side (docs/spec.md "Continue on another Side"): the steps of the dialog that talk to the daemons, over a plain request function so a test can fake it.
// The browser drives every step; the Hub routes each message to its Side by `cwd`, `sessionId` or `side`.
import type { ContinuedLink, Effort, Engine, GitBranchInfo, GitBranchResult, GitCommitFilesResult, GitDiffResult, GitFileChange, GitOperationResult, GitRemoteResult, GitRemoteUrlResult, GitStatusResult, PermissionMode, UploadResult, UploadsExportResult, Worktree, WorktreeCreateResult } from "@claude-ui/protocol";
import type { Request } from "./client.ts";
import { checkoutPlan, firstPrompt, rewritePaths, uploadPaths, type CheckoutPlan } from "./continue-side.ts";

/** A random key from crypto.getRandomValues (randomUUID is missing on plain http). */
export const randomKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export type Req = <T>(msg: Request) => Promise<T>;
export type StepError = Error & { code?: string };
const branchRef = (b: string) => `refs/heads/${b}`;
const fail = (message: string, code?: string): never => {
  throw Object.assign(new Error(message), code ? { code } : {});
};
const utf8ToBase64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/** What the Materials step shows: the branch, the files to commit, the push (or why there is none). */
export type Materials = { branch: string; files: GitFileChange[]; info: GitBranchInfo; head: string };
/** Reads the source repository. Throws with the reason the flow cannot go on (merge in progress, detached HEAD, no remote). */
export async function readMaterials(req: Req, cwd: string): Promise<Materials> {
  const op = (await req<GitOperationResult>({ type: "git.operation", cwd })).operation;
  if (op) fail(`Finish or abort the ${op.kind} in the Changes tab first.`, "operation");
  const status = (await req<GitStatusResult>({ type: "git.status", cwd })).status;
  if (!status) fail("This folder is not a git repository.", "not_git");
  const branch = status!.branch;
  const diff = (await req<GitDiffResult>({ type: "git.diff", cwd, base: "head" })).diff;
  const info = await readBranch(req, cwd, branch).catch(() => undefined);
  if (!info) return fail("Check out a branch first.", "detached");
  if (!info.remote) fail(info.why?.push ?? "This project has no remote. Push it to a remote first.", "no_remote");
  return { branch, files: (diff?.files ?? []).filter((f) => !f.submodule), info, head: info.local };
}
/** `git.branch` of a local branch; throws when it does not exist (also a detached HEAD, whose name is no branch). */
export async function readBranch(req: Req, cwd: string, branch: string): Promise<GitBranchInfo> {
  const info = (await req<GitBranchResult>({ type: "git.branch", cwd, ref: branchRef(branch) })).branch;
  if (!info) fail("This folder is not a git repository.", "not_git");
  return info!;
}
/** The paths of `git.commitFiles` for the checked files (a rename: both sides). */
export const pathsOf = (files: GitFileChange[]): string[] => [...new Set(files.flatMap((f) => [f.path, ...(f.oldPath !== undefined ? [f.oldPath] : [])]))];
/** What a push of this state does, in words for the dialog: `none` (nothing to push), `new` (a new upstream), `ahead` (n commits). */
export function pushKind(info: GitBranchInfo, committing: boolean): { kind: "none" } | { kind: "new" } | { kind: "ahead"; n: number } {
  if (!info.upstream || !info.tracking || info.trackingHash === undefined) return { kind: "new" };
  const n = (info.ahead ?? 0) + (committing ? 1 : 0);
  return n > 0 ? { kind: "ahead", n } : { kind: "none" };
}

/**
 * Commits the checked files (`approved`: the click on "Commit and push", or Bypass permissions) and pushes the branch exactly as `git.branch` shows it.
 * Without `approved` nothing is sent. A failed push throws with `committed` set: the commit stays.
 */
export async function commitAndPush(req: Req, o: { cwd: string; branch: string; paths: string[]; message: string; approved: boolean; push: boolean; onCommitted?: (hash: string) => void }): Promise<{ hash?: string; pushed: boolean; head: string }> {
  if (!o.approved) fail("Not approved", "not_approved");
  let hash: string | undefined;
  if (o.paths.length) {
    const r = (await req<GitCommitFilesResult>({ type: "git.commitFiles", cwd: o.cwd, paths: o.paths, message: o.message })).committed;
    hash = r?.hash;
    if (hash) o.onCommitted?.(hash);
  }
  let info = await readBranch(req, o.cwd, o.branch);
  if (!o.push) return { hash, pushed: false, head: info.local };
  try {
    for (let attempt = 0; ; attempt++) {
      if (!info.push) fail(info.why?.push ?? "This branch cannot be pushed", "no_push");
      try {
        await req<GitRemoteResult>({ type: "git.push", cwd: o.cwd, ref: branchRef(o.branch), local: info.local, argv: info.push!, ...(info.trackingHash && { tracking: info.trackingHash }) });
        return { hash, pushed: true, head: info.local };
      } catch (e) {
        // The remote moved since it was read: read again and send what git.branch shows now (never a command the daemon did not compute).
        if ((e as StepError).code !== "stale" || attempt > 0) throw e;
        info = await readBranch(req, o.cwd, o.branch);
      }
    }
  } catch (e) {
    throw Object.assign(e as Error, { committed: hash });
  }
}

export type StartInput = {
  source: { sessionId: string; cwd: string; head: string };
  target: { side: string; sideLabel: string; project: string; engine: Engine; model: string; effort: Effort; mode: PermissionMode };
  branch: string;
  handoff: string;
  handoffId: string;
  worktrees: Worktree[];
  /** A session of the target Side that is live in `cwd` (the main checkout is then left alone). */
  liveIn: (cwd: string) => boolean;
  /** The id of a session a failed earlier run created, so a Retry does not make another. */
  created?: string;
  /** The new session exists: a Retry passes it back as `created`. */
  onSession?: (id: string) => void;
  /** The idempotency key of the first prompt: the same on every Retry, so a prompt that arrived is not sent twice. */
  once?: string;
};
export type StartRow = "branch" | "session" | "files" | "prompt" | "link";
export type StartProgress = (row: StartRow, state: "run" | "done", note?: string) => void;
export type StartResult = { sessionId: string; cwd: string; warnings: string[] };

/** The branch on the target Side: reuse a worktree on it, switch a clean idle main checkout, else a new worktree. Returns the folder for the new session. */
export async function prepareBranch(req: Req, o: Pick<StartInput, "target" | "branch" | "worktrees" | "liveIn"> & { head: string }): Promise<string> {
  const side = o.target.side;
  const p = o.target.project;
  const on = <M extends Request>(m: M) => ({ ...m, side }) as M;
  const rem = await req<GitRemoteUrlResult>(on({ type: "git.remoteUrl", cwd: p }));
  const remote = rem.remote ?? "origin";
  await req<GitRemoteResult>(on({ type: "git.fetch", cwd: p }));
  const local = await readBranch((m) => req(on(m)), p, o.branch).catch(() => undefined);
  let diverged = false;
  if (local && local.local !== o.head) {
    // Behind the pushed head only: fast-forward through the command the daemon computed; anything else is the user's call.
    const behind = local.pull && local.upstream && (local.behind ?? 0) > 0 && (local.ahead ?? 0) === 0;
    if (behind) {
      await req(on({ type: "git.pull", cwd: p, ref: branchRef(o.branch), local: local.local, argv: local.pull!, ...(local.upstreamHash && { tracking: local.upstreamHash }) }));
      const again = await readBranch((m) => req(on(m)), p, o.branch).catch(() => undefined);
      diverged = !again || again.local !== o.head;
    } else diverged = true;
  }
  const status = (await req<GitStatusResult>(on({ type: "git.status", cwd: p }))).status;
  const dirty = ((await req<GitDiffResult>(on({ type: "git.diff", cwd: p, base: "head" }))).diff?.files.length ?? 0) > 0;
  const plan: CheckoutPlan = checkoutPlan({ project: p, branch: o.branch, remote, mainBranch: status?.branch, mainClean: !dirty, mainBusy: o.liveIn(p), worktrees: o.worktrees, localExists: !!local, diverged });
  if (plan.kind === "stop") return fail(plan.why, "stop");
  let cwd: string;
  if (plan.kind === "use") {
    // A worktree already on the branch: its uncommitted work would mix into the new session.
    if (plan.cwd !== p && ((await req<GitDiffResult>(on({ type: "git.diff", cwd: plan.cwd, base: "head" }))).diff?.files.length ?? 0) > 0) return fail(`${plan.cwd} has uncommitted changes`, "stop");
    cwd = plan.cwd;
  } else if (plan.kind === "switch") {
    await req(on({ type: "git.checkout", cwd: p, ref: plan.ref }));
    cwd = p;
  } else cwd = (await req<WorktreeCreateResult>(on({ type: "worktree.create", cwd: p, checkout: plan.checkout }))).path;
  // The session must work on exactly what was pushed: a remote-tracking ref of another remote, or a stale one, would start it on an old commit.
  const now = await readBranch((m) => req(on(m)), cwd, o.branch).catch(() => undefined);
  if (!now || now.local !== o.head) return fail(`Branch ${o.branch} on ${o.target.sideLabel} is not at the pushed commit; update it there and retry`, "stop");
  return cwd;
}

/** Step 4: the branch on the target, the session, the copied files, the first prompt, the link on the source. A thrown error names the row in `row`. */
export async function startOnTarget(req: Req, o: StartInput, progress: StartProgress, now: () => number = Date.now, nonce: () => string = randomKey): Promise<StartResult> {
  const side = o.target.side;
  const on = <M extends Request>(m: M) => ({ ...m, side }) as M;
  const warnings: string[] = [];
  const row = async <T>(r: StartRow, f: () => Promise<T>): Promise<T> => {
    progress(r, "run");
    try {
      const v = await f();
      progress(r, "done");
      return v;
    } catch (e) {
      throw Object.assign(e as Error, { row: r });
    }
  };
  const cwd = await row("branch", () => prepareBranch(req, { ...o, head: o.source.head }));
  const sessionId = await row("session", async () => {
    if (o.created) return o.created;
    const { session } = await req<{ session: { id: string; permissionMode: PermissionMode; permissionModes: PermissionMode[] } }>(on({ type: "session.create", cwd, engine: o.target.engine, model: o.target.model, effort: o.target.effort }));
    if (session.permissionMode !== o.target.mode && session.permissionModes.includes(o.target.mode)) await req(on({ type: "session.setPermissionMode", sessionId: session.id, mode: o.target.mode }));
    o.onSession?.(session.id);
    return session.id;
  });
  const text = await row("files", async () => {
    let body = o.handoff;
    const paths = uploadPaths(body);
    if (paths.length) {
      const ex = await req<UploadsExportResult>({ type: "uploads.export", sessionId: o.source.sessionId, paths });
      const map: Record<string, string> = {};
      for (const f of ex.files) {
        try {
          map[f.path] = (await req<UploadResult>(on({ type: "fs.upload", sessionId, name: f.name, data: f.data }))).path;
        } catch (e) {
          warnings.push(`${f.name} was not copied: ${(e as Error).message}`);
        }
      }
      for (const s of ex.skipped) warnings.push(`${s.path} was not copied (${s.why === "too_large" ? "too large" : s.why === "missing" ? "missing" : "not in the upload folder"})`);
      body = rewritePaths(body, map);
    }
    let handoffPath: string | undefined;
    try {
      handoffPath = (await req<UploadResult>(on({ type: "fs.upload", sessionId, name: "handoff.md", data: utf8ToBase64(body) }))).path;
    } catch (e) {
      warnings.push(`handoff.md was not saved: ${(e as Error).message}`);
    }
    return firstPrompt({ sourceId: o.source.sessionId, side, handoff: body, handoffPath });
  });
  await row("prompt", () => req(on({ type: "session.prompt", sessionId, text: text, once: o.once ?? nonce() })));
  const to: ContinuedLink = { sessionId, side, sideLabel: o.target.sideLabel, cwd, at: now() };
  await row("link", async () => {
    try {
      await req({ type: "session.continued", sessionId: o.source.sessionId, handoffId: o.handoffId, to });
    } catch (e) {
      warnings.push(`The link card was not saved: ${(e as Error).message}`);
    }
  });
  return { sessionId, cwd, warnings };
}

