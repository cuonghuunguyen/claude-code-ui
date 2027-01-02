// Area: git requests of the Changes tab, the Git log and the branch and tag dialogs (`git.*`).
// Per-connection state: the running reword, signed tag and commit message generation; `close` aborts them.
import { basename, isAbsolute } from "node:path";
import { MAX_FILE_BYTES, decodeText } from "./text-file.ts";
import type { GitTypes } from "./areas.ts";
import type { DaemonContext } from "./daemon-context.ts";
import type { Area, Msg, Respond } from "./dispatch.ts";
import { readGit } from "./git-read.ts";
import { GitRequestError, NOT_TOP, answer, gitRequest, read as gitRead, write as gitWrite } from "./git-request.ts";
import { WorktreeError, gitBlame, gitDiff, gitFileAt, gitLog, gitOperationOf, gitRefs, gitShow, isHash } from "./git.ts";
import { gitBranch, gitFetch, gitRemoteUrl, gitPull, gitPush, gitTagDelete, gitTagRemote } from "./git-remote.ts";
import { COMMIT_SYSTEM, DEFAULT_COMMIT_MODEL, generateCommitMessage, generateConfig, instructionFor, promptFor, unfence, warmWanted } from "./commit-message.ts";
import { commitMessageSettings } from "./project-overrides.ts";
import { gitAbort, gitBranchCreate, gitCheckout, gitCommitAction, gitCommitDiff, gitCommitFiles, gitCommitMenu, gitContinue, gitMergeRebase, gitReword, gitRollback, gitRollbackHunk, gitRollbackPreview, gitStash, gitStashList, gitStashPush, gitTag, gitTagCreate, gitTagSigning } from "./git-write.ts";

export type GitAreaContext = Pick<DaemonContext, "git" | "refused" | "statusOf" | "reposOf" | "lastOpen" | "localHistory" | "netSlot" | "appSettings" | "warmCommit" | "claudeAccounts" | "catalogues" | "projects"> & { opts: Pick<DaemonContext["opts"], "query"> };

export function createGitArea(ctx: GitAreaContext): Area<GitTypes> {
  const { git, refused, statusOf, reposOf, lastOpen, localHistory, netSlot, appSettings, warmCommit, claudeAccounts, catalogues, projects, opts } = ctx;
  /** The running `git.commitMessage` of this connection: stopped by `git.commitMessageCancel`, a newer one, and the close. */
  let generating: AbortController | undefined;
  /** The signed `git.tagCreate` of this connection, aborted by `git.tagCancel` and when the connection closes. */
  let tagging: AbortController | undefined;
  /** The `git.reword` of this connection, aborted by `git.rewordCancel` and when the connection closes. */
  let rewording: AbortController | undefined;

  const status = async (msg: Msg<"git.status">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd) => ({ status: await statusOf(cwd) }), JSON.stringify([appSettings.get().git.ignoreSubmodules]))));
  const readForHub = async (msg: Msg<"git.read">, r: Respond) =>
    // Paths and output are never logged.
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => {
      const folders = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 10_000 && v.every((x) => typeof x === "string");
      if ((msg.what !== "status" && msg.what !== "diff") || !folders(msg.denied) || !folders(msg.granted)) throw new GitRequestError("bad_request", "what must be status or diff, denied and granted a list of folders");
      const within = git.allowed(msg.within);
      if (!within) throw new GitRequestError("bad_request", "The folder is outside the project.");
      // The stored list, not `session.list`: that leaves out a Project whose folder is gone, and the Hub cannot name it.
      const stored = projects.list([]).filter((path) => !msg.granted.includes(path));
      const denied = [...stored.map((path) => ({ path, ...(git.allowed(path) && { name: basename(path) }) })), ...msg.denied.map((path) => ({ path }))];
      return { read: await readGit(cwd, { what: msg.what, within, denied, file: msg.file, staged: msg.staged === true }, inside) };
    })));
  const refs = async (msg: Msg<"git.refs">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ refs: await gitRefs(cwd, inside) }), "")));
  const repos = async (msg: Msg<"git.repos">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd) => {
      const files = msg.openFiles;
      if (files !== undefined && (!Array.isArray(files) || files.length > 50 || files.some((f) => typeof f !== "string" || f.length > 4096 || f.includes("\0")))) throw new GitRequestError("bad_request", "openFiles must be at most 50 paths");
      const open = (files ?? []).filter((f) => isAbsolute(f) && !refused(f));
      if (lastOpen.size > 64) lastOpen.clear();
      lastOpen.set(cwd, open);
      return await reposOf(cwd, open, msg.fresh === true);
    })));
  /** The arguments of a log, diff, commit, blame or fileAt request that change its result (the share key; `exact` and the connection are not part of it). */
  const shareKey = (msg: Msg<"git.log" | "git.diff" | "git.commit" | "git.blame" | "git.fileAt">) =>
    JSON.stringify(
      msg.type === "git.log" ? [msg.skip, msg.limit, msg.ref, msg.author, msg.text, msg.fresh === true, msg.path]
      : msg.type === "git.diff" ? [msg.base, msg.ref, appSettings.get().git.ignoreSubmodules]
      : msg.type === "git.commit" ? [msg.hash]
      : msg.type === "git.blame" ? [msg.path]
      : [msg.hash, msg.path],
    );
  const logDiffCommitBlameFileAt = async (msg: Msg<"git.log" | "git.diff" | "git.commit" | "git.blame" | "git.fileAt">, r: Respond) =>
    // No filter text in the log (it may hold a secret).
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => {
      if (msg.type === "git.log") return { log: await gitLog(cwd, { skip: msg.skip, limit: msg.limit, ref: msg.ref, author: msg.author, text: msg.text, fresh: msg.fresh === true, path: msg.path, allowed: inside }) };
      if (msg.type === "git.diff") return { diff: await gitDiff(cwd, { base: msg.base, ref: msg.ref, allowed: inside, ignoreSubmodules: appSettings.get().git.ignoreSubmodules }) };
      if (msg.type === "git.commit") {
        const c = await gitShow(cwd, msg.hash, inside);
        if (!c) throw new GitRequestError("not_git", "Not in a git repository");
        return { commit: c };
      }
      if (msg.type === "git.blame") return { blame: await gitBlame(cwd, msg.path, inside, MAX_FILE_BYTES) };
      const buf = await gitFileAt(cwd, msg.hash, msg.path, inside, MAX_FILE_BYTES);
      const t = decodeText(buf);
      if ("code" in t) throw new GitRequestError(t.code, `${t.code === "binary" ? "binary file" : "not UTF-8 text"}: ${msg.path}`, buf.length);
      return { content: t.content };
    }, shareKey(msg))));
  const fetch = async (msg: Msg<"git.fetch">, r: Respond) =>
    // Output and URLs are never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      if (msg.defaultRemote !== undefined && typeof msg.defaultRemote !== "boolean") throw new GitRequestError("bad_request", "defaultRemote must be a boolean");
      return { remote: await (msg.defaultRemote ? netSlot(() => gitFetch(cwd, { allowed: inside, defaultRemote: true })) : gitFetch(cwd, { allowed: inside })) };
    })));
  const commitFiles = async (msg: Msg<"git.commitFiles">, r: Respond) =>
    // Paths, message and output are never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => ({ committed: await gitCommitFiles(cwd, { paths: msg.paths, message: msg.message, amend: msg.amend, push: msg.push, allowed: inside }) }))));
  const rollback = async (msg: Msg<"git.rollbackPreview" | "git.rollback" | "git.rollbackHunk">, r: Respond) =>
    // Paths and output are never logged.
    answer(r, await gitRequest(git, msg, (msg.type === "git.rollbackPreview" ? gitRead : gitWrite)(async (cwd, inside) => {
      const o = { allowed: inside, snapshot: localHistory.before };
      if (msg.type === "git.rollbackPreview") return { preview: await gitRollbackPreview(cwd, { paths: msg.paths, ...o }) };
      return { rolledBack: await (msg.type === "git.rollback" ? gitRollback(cwd, { paths: msg.paths, token: msg.token, deleteAdded: msg.deleteAdded, ...o }) : gitRollbackHunk(cwd, { path: msg.path, hunk: msg.hunk, maxBytes: MAX_FILE_BYTES, ...o })) };
    })));
  const mergeRebase = async (msg: Msg<"git.merge" | "git.rebase">, r: Respond) =>
    // Output is never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => ({ written: await gitMergeRebase(cwd, msg.type === "git.merge" ? "merge" : "rebase", { ref: msg.ref, local: msg.local, headRef: msg.headRef, headHash: msg.headHash, argv: msg.argv, allowed: inside }) }))));
  const continueAbort = async (msg: Msg<"git.continue" | "git.abort">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => ({ written: await (msg.type === "git.continue" ? gitContinue : gitAbort)(cwd, { kind: msg.kind, allowed: inside, snapshot: localHistory.before }) }))));
  const commitMenu = async (msg: Msg<"git.commitMenu">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ commitMenu: await gitCommitMenu(cwd, { hash: msg.hash, hard: msg.hard, allowed: inside }) }))));
  const commitAction = async (msg: Msg<"git.undoCommit" | "git.revert" | "git.cherryPick" | "git.reset">, r: Respond) =>
    // Output is never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      const action = msg.type === "git.undoCommit" ? "undo" : msg.type === "git.cherryPick" ? "cherryPick" : msg.type === "git.revert" ? "revert" : "reset";
      return { written: await gitCommitAction(cwd, action, { hash: msg.hash, headRef: msg.headRef, headHash: msg.headHash, argv: msg.argv, mode: msg.type === "git.reset" ? msg.mode : undefined, dirty: msg.type === "git.reset" ? msg.dirty : undefined, snapshot: localHistory.before, allowed: inside }) };
    })));
  const reword = async (msg: Msg<"git.reword">, r: Respond) =>
    // Output is never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      const ctl = (rewording = new AbortController());
      try {
        return { written: await gitReword(cwd, { hash: msg.hash, message: msg.message, headRef: msg.headRef, headHash: msg.headHash, argv: msg.argv, signal: ctl.signal, allowed: inside }) };
      } finally {
        if (rewording === ctl) rewording = undefined;
      }
    })));
  const rewordCancel = async (_msg: Msg<"git.rewordCancel">, r: Respond) => {
    rewording?.abort();
    return r.reply({});
  };
  const branchCreateCheckout = async (msg: Msg<"git.branchCreate" | "git.checkout">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      const o = { allowed: inside, snapshot: localHistory.before };
      return { written: await (msg.type === "git.checkout" ? gitCheckout(cwd, { ref: msg.ref, smart: msg.smart, ...o }) : gitBranchCreate(cwd, { name: msg.name, at: msg.at, checkout: msg.checkout, smart: msg.smart, ...o })) };
    })));
  const tagCreateDelete = async (msg: Msg<"git.tagCreate" | "git.tagDelete">, r: Respond) =>
    // Output and URLs are never logged.
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      const o = { allowed: inside };
      const ctl = msg.type === "git.tagCreate" ? (tagging = new AbortController()) : undefined;
      try {
        return { written: await (msg.type === "git.tagCreate" ? gitTagCreate(cwd, { hash: msg.hash, name: msg.name, message: msg.message, sign: msg.sign, argv: msg.argv, signal: ctl!.signal, ...o }) : gitTagDelete(cwd, { name: msg.name, hash: msg.hash, argv: msg.argv, remotes: msg.remotes, ...o })) };
      } finally {
        if (ctl && tagging === ctl) tagging = undefined;
      }
    })));
  const tagCancel = async (_msg: Msg<"git.tagCancel">, r: Respond) => {
    tagging?.abort();
    return r.reply({});
  };
  const tagSigning = async (msg: Msg<"git.tagSigning">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ signing: await gitTagSigning(cwd, { allowed: inside }) }))));
  const tagOrRemote = async (msg: Msg<"git.tag" | "git.tagRemote">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => {
      if (msg.type === "git.tag") return { tag: await gitTag(cwd, { name: msg.name, allowed: inside }) };
      return { remoteTag: await netSlot(() => gitTagRemote(cwd, { name: msg.name, remote: msg.remote, allowed: inside })) };
    })));
  const operation = async (msg: Msg<"git.operation">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ operation: await gitOperationOf(cwd, inside) }), "")));
  const stashList = async (msg: Msg<"git.stashList">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ stashes: await gitStashList(cwd, { allowed: inside }) }))));
  const stash = async (msg: Msg<"git.stashPush" | "git.stashApply" | "git.stashPop" | "git.stashDrop">, r: Respond) => {
    const VERB = { "git.stashApply": "apply", "git.stashPop": "pop", "git.stashDrop": "drop" } as const;
    // Output is never logged.
    return answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => ({
      written: msg.type === "git.stashPush"
        ? await gitStashPush(cwd, { message: msg.message, includeUntracked: msg.includeUntracked, allowed: inside })
        : await gitStash(cwd, VERB[msg.type], { index: msg.index, hash: msg.hash, allowed: inside, snapshot: localHistory.before }),
    }))));
  };
  const commitMessageCancel = async (_msg: Msg<"git.commitMessageCancel">, r: Respond) => {
    generating?.abort();
    return r.reply({});
  };
  const commitMessage = async (msg: Msg<"git.commitMessage">, r: Respond) => {
    // Before any await or early return: a cancel or a close at any moment aborts this request.
    generating?.abort();
    const ctl = (generating = new AbortController());
    try {
      return answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => {
        // `project` is only a key of the settings map: never a path.
        if (msg.project !== undefined && (typeof msg.project !== "string" || msg.project.length > 4096 || msg.project.includes("\0"))) throw new GitRequestError("bad_request", "project must be a project folder");
        // Paths, diff, instruction and reply are never logged.
        const d = await gitCommitDiff(cwd, { paths: msg.paths, allowed: inside });
        if (!d) throw new GitRequestError("not_git", NOT_TOP);
        const prompt = promptFor(instructionFor(appSettings.get().git, msg.project), d);
        // The Project's Claude account: a diff of a Project with its own account does not go out on the global one. The warm process runs on the global account only.
        const account = claudeAccounts.of(cwd);
        const settings = appSettings.get();
        const eff = commitMessageSettings(settings, msg.project ?? cwd);
        const cut = d.cut ? { truncated: true as const } : {};
        // OpenCode or Codex: one temporary tool-less session. It never falls back to another Engine.
        const viaEngine = async (engine: "opencode" | "codex", model: string): Promise<string> => {
          const name = engine === "codex" ? "Codex" : "OpenCode";
          // The Hub puts the name of the Side before a `codex_*` error.
          const failed = (message: string) => new WorktreeError(engine === "codex" ? "codex_failed" : "generate_failed", message);
          const catalogue = catalogues.byName(engine);
          const oneShot = catalogue?.oneShot;
          if (!oneShot) throw failed(`${name} is not available`);
          const off = catalogue.off?.();
          if (off) throw new GitRequestError(off.code, off.message);
          const run = new AbortController();
          let timedOut = false;
          const timer = setTimeout(() => ((timedOut = true), run.abort()), generateConfig.timeout);
          const stop = () => run.abort();
          ctl.signal.addEventListener("abort", stop, { once: true });
          if (ctl.signal.aborted) run.abort();
          try {
            const text = unfence(await oneShot({ cwd, system: COMMIT_SYSTEM, text: prompt, model, signal: run.signal }));
            if (!text) throw failed(`${name} returned no message`);
            return text;
          } catch (e) {
            if (e instanceof WorktreeError) throw e;
            if (timedOut) throw engine === "codex" ? failed("Codex did not answer in time") : new WorktreeError("timeout", `${name} did not answer in time`);
            if (ctl.signal.aborted) throw new WorktreeError("cancelled", "cancelled");
            throw failed((e as Error).message);
          } finally {
            clearTimeout(timer);
            ctl.signal.removeEventListener("abort", stop);
          }
        };
        if (eff.engine === "codex") return { message: await viaEngine("codex", eff.codexModel), engine: "codex", ...cut };
        if (eff.engine === "opencode") {
          if (!eff.openCodeModel) throw new GitRequestError("commit_model_missing", "Pick an OpenCode model in Settings › Files & Git › Commit message");
          return { message: await viaEngine("opencode", eff.openCodeModel), engine: "opencode", ...cut };
        }
        // The warm process runs on the global account, engine and model only.
        const warm = account.global && warmWanted(settings) && eff.model === (settings.git.commitMessageModel || DEFAULT_COMMIT_MODEL);
        try {
          const message = await generateCommitMessage({ cwd, prompt, signal: ctl.signal, query: opts.query, env: account.env, model: eff.model, ...(warm && { warm: warmCommit }) });
          return { message, engine: "claude", ...cut };
        } catch (e) {
          if (!(e instanceof WorktreeError) || e.code !== "generate_auth") throw e;
          // Claude is not logged in: the one case that falls back, and only to a set OpenCode model. Never to or from Codex: that would send the code to a company the user did not choose.
          if (!eff.openCodeModel) throw new WorktreeError("generate_failed", e.message);
          return { message: await viaEngine("opencode", eff.openCodeModel), engine: "opencode", fellBack: true, ...cut };
        }
      })));
    } finally {
      if (generating === ctl) generating = undefined;
    }
  };
  const branch = async (msg: Msg<"git.branch">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => ({ branch: await gitBranch(cwd, msg.ref, { allowed: inside }) }))));
  // The URL leaves the daemon only in this reply (a URL may hold a token): never logged.
  const remoteUrl = async (msg: Msg<"git.remoteUrl">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitRead(async (cwd, inside) => {
      if (msg.remote !== undefined && (typeof msg.remote !== "string" || msg.remote.length > 255 || msg.remote.startsWith("-"))) throw new GitRequestError("bad_request", "remote must be a remote name");
      return (await gitRemoteUrl(cwd, { allowed: inside, remote: msg.remote })) ?? { url: null };
    })));
  const pushPull = async (msg: Msg<"git.push" | "git.pull">, r: Respond) =>
    answer(r, await gitRequest(git, msg, gitWrite(async (cwd, inside) => {
      if (typeof msg.ref !== "string" || !isHash(msg.local) || !Array.isArray(msg.argv) || !msg.argv.every((a) => typeof a === "string") || (msg.type === "git.push" && msg.lease !== undefined && !isHash(msg.lease))) throw new GitRequestError("bad_request", "ref, local, lease and argv must be a branch, full commit hashes and the shown command");
      // Output and URLs are never logged.
      return { remote: msg.type === "git.push" ? await gitPush(cwd, { ref: msg.ref, local: msg.local, argv: msg.argv, lease: msg.lease, tracking: msg.tracking, allowed: inside }) : await gitPull(cwd, { ref: msg.ref, local: msg.local, argv: msg.argv, tracking: msg.tracking, allowed: inside }) };
    })));

  return {
    handlers: {
      "git.status": status,
    "git.read": readForHub,
      "git.refs": refs,
      "git.repos": repos,
      "git.log": logDiffCommitBlameFileAt,
      "git.diff": logDiffCommitBlameFileAt,
      "git.commit": logDiffCommitBlameFileAt,
      "git.blame": logDiffCommitBlameFileAt,
      "git.fileAt": logDiffCommitBlameFileAt,
      "git.fetch": fetch,
      "git.commitFiles": commitFiles,
      "git.rollbackPreview": rollback,
      "git.rollback": rollback,
      "git.rollbackHunk": rollback,
      "git.merge": mergeRebase,
      "git.rebase": mergeRebase,
      "git.continue": continueAbort,
      "git.abort": continueAbort,
      "git.commitMenu": commitMenu,
      "git.undoCommit": commitAction,
      "git.revert": commitAction,
      "git.cherryPick": commitAction,
      "git.reset": commitAction,
      "git.reword": reword,
      "git.rewordCancel": rewordCancel,
      "git.branchCreate": branchCreateCheckout,
      "git.checkout": branchCreateCheckout,
      "git.tagCreate": tagCreateDelete,
      "git.tagDelete": tagCreateDelete,
      "git.tagCancel": tagCancel,
      "git.tagSigning": tagSigning,
      "git.tag": tagOrRemote,
      "git.tagRemote": tagOrRemote,
      "git.operation": operation,
      "git.stashList": stashList,
      "git.stashPush": stash,
      "git.stashApply": stash,
      "git.stashPop": stash,
      "git.stashDrop": stash,
      "git.commitMessageCancel": commitMessageCancel,
      "git.commitMessage": commitMessage,
      "git.branch": branch,
      "git.remoteUrl": remoteUrl,
      "git.push": pushPull,
      "git.pull": pushPull,
    },
    close() {
      generating?.abort();
      tagging?.abort();
      rewording?.abort();
    },
  };
}
