// Area: sessions and what hangs on them (`session.*`, `sessions.search`, `fs.upload`, `permission.respond`, `question.respond`, `models.list`,
// `project.*`, `back.*`, `aside.*`, `worker.*`, `artifact.preview`): the remainder of the dispatched types.
// Per-connection state: the session subscriptions and feeds and the running transcript search; `close` releases them.
import { PEER_TEXT_MAX } from "./peer-links.ts";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DEFAULT_ENGINE, ENGINES, EFFORTS, imageBlock, KNOWN_HASH_MAX, LOCAL_SIDE, KNOWN_ID_MAX, KNOWN_MAX, MAX_SEARCH_CHARS, MIN_SEARCH_CHARS, isSupported, MAX_UPLOAD_BYTES, CONTINUE_EXPORT_FILES, PERMISSION_MODES, BACK_MARKS_MAX, DISCUSSION_MAX, DISCUSSION_OUTCOME_MAX, DISCUSSION_POINTS_MAX, type AsideOpenResult, type CreateResult, type FirstSend, type PermissionMode, type Discussion, type DiscussionPoint, type DiscussionPointResult, type PromptResult, type QuickCompactResult, type UploadsExportResult, type RewindMode, type SessionForkResult, type SessionIdsResult, type SessionShareResult } from "@claude-ui/protocol";
import type { SessionsTypes } from "./areas.ts";
import type { DaemonContext } from "./daemon-context.ts";
import type { Area, Connection, Handlers, Msg, Respond } from "./dispatch.ts";
import type { ArtifactAsset } from "./artifact-preview.ts";
import { checkCarry, checkPoint, newPoint, openOf, pointFrame, total as discussionsTotal } from "./discussions.ts";
import { coldDecide, skipsColdCheck, type ColdBase, type ColdOffer } from "./cold-cache.ts";
import { ToolError } from "./daemon-mcp.ts";
import { readSession } from "./session-text.ts";
import { checkSet, find as findMark, total as marksTotal, upsert as upsertMark } from "./back-marks.ts";
import { transcriptFile } from "./claude-catalogue.ts";
import { searchTranscripts } from "./content-search.ts";
import { DeniedRetryError } from "./denied-retry.ts";
import { EngineError, isModel } from "./engine-catalogue.ts";
import { UnsupportedError } from "./engine.ts";
import { real } from "./fd-check.ts";
import { createFeeds } from "./feed.ts";
import { localSettingsFile } from "./local-settings.ts";
import { checkRemoteWorker } from "./orchestration.ts";
import { redact } from "./plugins.ts";
import { trim } from "./projects.ts";
import { clearSearchCache } from "./search.ts";
import type { Session } from "./session.ts";
import { SESSION_DIR } from "./uploads.ts";
import { HANDOFF_ID, cleanLinks, handoffPrompt, linkOk } from "./handoff.ts";
import { randomBytes } from "node:crypto";
import { createOnce, remember, sendOnce } from "./first-send.ts";
import { MEDIA_CHUNK, MEDIA_TTL_MS } from "./media.ts";

type DiscussionType = `discussion.${"point" | "done" | "outcome" | "skip" | "deletePoint" | "end" | "cancelSend" | "cancel" | "update"}`;
const REWIND_MODES: RewindMode[] = ["code", "conversation", "both"];

/** The reply field with the folders of the session's plan files (a side's own reply carries its own). */
const planDirsOf = (s: object) => {
  const dirs = (s as { planDirs?: () => string[] | undefined }).planDirs?.();
  return dirs ? { planDirs: dirs } : {};
};

/** `session.subscribe` `known` as a part id -> hash map; undefined when absent, null when malformed (GH-771). */
function parseKnown(v: unknown): Map<string, string> | undefined | null {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > KNOWN_MAX) return null;
  const out = new Map<string, string>();
  for (const e of v) {
    if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== "string" || typeof e[1] !== "string" || e[0].length > KNOWN_ID_MAX || e[1].length > KNOWN_HASH_MAX) return null;
    out.set(e[0], e[1]);
  }
  return out;
}

export type SessionsAreaContext = Pick<DaemonContext, "sessions" | "findSession" | "restoreRefusal" | "locate" | "titleOf" | "list" | "listVersions" | "sessionIds" | "catalogues" | "rememberEngine" | "rememberLastUsed" | "addProject" | "projects" | "allowed" | "inside" | "refused" | "isRemoving" | "deleting" | "uploads" | "uploadOwnerOf" | "firstSend" | "localFiles" | "localFilesCache" | "mirror" | "holds" | "unhold" | "queue" | "sendPrompt" | "runBash" | "autoContinue" | "turnMarks" | "compactArchive" | "briefDropped" | "briefFailed" | "updateDiscussion" | "endDiscussion" | "cancelDiscussionSend" | "discussionSendTaken" | "dropDiscussionItem" | "outcomeDropped" | "startOutcome" | "startBrief" | "dropQueuedBrief" | "asideOf" | "assistantDir" | "isAssistantDir" | "settings" | "saveSettings" | "inheritSchedule" | "orchestration" | "assistant" | "scheduler" | "deleteSessionById" | "appSettings" | "broadcast" | "broadcastSettings" | "clock" | "perfMon" | "logEpoch" | "media" | "checkArtifact" | "readArtifactPiece" | "scratchpadRoot" | "within" | "transcripts" | "transcriptCwd" | "sessionCwd" | "projectsDir" | "port">;

export function createSessionsArea(ctx: SessionsAreaContext, conn: Connection): Area<SessionsTypes> {
  const { assistantDir, isAssistantDir, sessions, findSession, restoreRefusal, locate, titleOf, list, listVersions, sessionIds, catalogues, rememberEngine, rememberLastUsed, addProject, projects, allowed, inside, refused, isRemoving, deleting, uploads, uploadOwnerOf, firstSend, localFiles, localFilesCache, mirror, holds, unhold, queue, sendPrompt, runBash, autoContinue, turnMarks, compactArchive, briefDropped, briefFailed, updateDiscussion, endDiscussion, cancelDiscussionSend, discussionSendTaken, dropDiscussionItem, outcomeDropped, startOutcome, startBrief, dropQueuedBrief, asideOf, settings, saveSettings, inheritSchedule, orchestration, assistant, scheduler, deleteSessionById, appSettings, broadcast, broadcastSettings, clock, perfMon, logEpoch, media, checkArtifact, readArtifactPiece, scratchpadRoot, within, transcripts, transcriptCwd, sessionCwd, projectsDir, port } = ctx;
  const unsubscribes = new Map<string, () => void>();
  /** This connection's session feeds: events go to the socket while its buffer allows, else from the log later (feed.ts). */
  const feeds = createFeeds(conn.ws, (e) => conn.send(e));
  let subscribeOrder = 0;
  let searching: AbortController | undefined;
  const find = async (r: Respond, id: string, background = false) => {
    const s = await findSession(id, background);
    if (s) return s;
    const why = restoreRefusal(id) ?? { code: "unknown_session", message: `no session ${id}` };
    r.fail(why.code, why.message);
  };

  const createOne = async (msg: Msg<"session.create">, r: Respond) => {
    // The Assistant's folder (docs/spec.md "Assistant"): created on first use, so the first session of a fresh install finds it.
    if (typeof msg.cwd === "string" && isAbsolute(msg.cwd) && resolve(msg.cwd) === resolve(assistantDir)) mkdirSync(join(assistantDir, "notes"), { recursive: true });
    const assistant = typeof msg.cwd === "string" && isAssistantDir(msg.cwd);
    if (typeof msg.cwd === "string" && refused(msg.cwd)) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    if (typeof msg.cwd !== "string" || !existsSync(msg.cwd) || !statSync(msg.cwd).isDirectory())
      return r.fail("bad_cwd", `not a directory: ${msg.cwd}`);
    if (msg.model !== undefined && !isModel(msg.model)) return r.fail("bad_model", "model must be a non-empty string");
    if (msg.engine !== undefined && !(ENGINES as readonly unknown[]).includes(msg.engine)) return r.fail("bad_request", `engine must be one of ${ENGINES.join(", ")}`);
    const cwd = allowed(msg.cwd);
    if (!cwd) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    if (isRemoving(cwd)) return r.fail("worktree_removing", "This worktree is being removed");
    const catalogue = catalogues.byName(msg.engine ?? DEFAULT_ENGINE);
    if (!catalogue) return r.fail("bad_request", `no engine ${msg.engine}`);
    // GH-575: a Hub's coordinator starts a worker here (docs/spec.md "Orchestration"): its own mode and effort, and the Side link written before the reply.
    const worker = msg.worker;
    if (worker !== undefined) {
      const bad = checkRemoteWorker(worker, msg.permissionMode);
      if (bad) return r.fail("bad_request", bad);
    }
    if (msg.permissionMode !== undefined && !PERMISSION_MODES.includes(msg.permissionMode)) return r.fail("bad_request", `permissionMode must be one of ${PERMISSION_MODES.join(", ")}`);
    if (msg.effort !== undefined && !EFFORTS.includes(msg.effort)) return r.fail("bad_request", `effort must be one of ${EFFORTS.join(", ")}`);
    // A repeat of a create whose reply was lost (same draft token, cwd and Engine, session still loaded): that session, not a second one.
    const draft = typeof msg.draft === "string" && msg.draft ? msg.draft : undefined;
    // The reply, after the first message when the request carries one.
    const finish = async (s: Session, extra: object = {}) => {
      const first = msg.first && (await startFirst(s, msg, msg.first));
      return r.reply({ session: { ...s.info(), ...extra }, ...(first && { first }) } satisfies CreateResult);
    };
    const made = draft ? sessions.get(firstSend.byDraft.get(draft) ?? "") : undefined;
    if (made && made.cwd === cwd && made.info().engine === catalogue.engine.name) return finish(made);
    let s: Session | undefined;
    try {
      // An Engine that lets us choose the session id takes the one of the draft's uploads.
      s = await catalogue.create(cwd, { model: msg.model, permissionMode: msg.permissionMode ?? (await catalogue.startMode(cwd, msg.model)), ...(msg.effort !== undefined && { effort: msg.effort }) }, { draft: msg.draft });
    } catch (err) {
      if (err instanceof EngineError) return r.fail(err.code, err.message);
      throw err;
    }
    // A removal may have started during the awaits: no live session in a deleted directory.
    if (!s) return r.fail("worktree_removing", "This worktree is being removed");
    if (draft) remember(firstSend.byDraft, draft, s.id);
    // An Engine that chooses the id itself did not take the folder of the files attached to this draft.
    const attached = draft && uploads.claim(draft);
    if (attached) saveSettings(() => settings.set(s!.id, { uploads: attached }));
    if (assistant) {
      // No await since the create: the next session.list already has the link. The folder keeps its own last-used choice (the Assistant draft starts on it), never the global Engine (it is no Project).
      if (!conn.fromHub) rememberLastUsed(LOCAL_SIDE, cwd, catalogue.engine.name, msg.model, msg.effort);
      saveSettings(() => settings.set(s!.id, { assistant: true as const }));
      broadcast({ type: "sessions.changed" });
      return finish(s, { assistant: true });
    }
    rememberEngine(catalogue.engine.name, cwd);
    // On a Side the Hub records it (sides.ts `onCreated`): the web reads the Hub's settings only.
    if (!conn.fromHub) rememberLastUsed(LOCAL_SIDE, cwd, catalogue.engine.name, msg.model, msg.effort);
    if (worker) {
      const id = s.id;
      try {
        saveSettings(() => settings.set(id, { coordinatorId: worker.coordinatorId, name: worker.name, cwd, remote: true, ...(worker.agent && { agent: worker.agent }), ...(worker.keepOpen && { keepOpen: true as const }), ...(worker.depth !== undefined && { depth: worker.depth }), ...(worker.fromScheduled && { fromScheduled: true as const }) }));
      } catch (e) {
        // No worker without its link: the Hub gets the error and creates nothing.
        void deleteSessionById(id);
        return r.fail("worker_failed", `the worker link was not saved: ${(e as Error).message}`);
      }
      broadcast({ type: "sessions.changed" });
    }
    return finish(s);
  };
  /** Why `first` of a `session.create` is refused, before anything is created. */
  const badFirst = (msg: Msg<"session.create">): [string, string] | undefined => {
    const f = msg.first as Record<string, unknown> | null;
    const short = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
    if (!f || typeof f !== "object" || !short(f.once) || msg.worker !== undefined) return ["bad_request", "first needs a once key of 1 to 200 characters and no worker"];
    if (!knownMode(f.permissionMode as never)) return ["bad_request", `unknown permission mode ${String(f.permissionMode)}`];
    if (f.agent !== undefined && !short(f.agent)) return ["bad_request", "first.agent must be a non-empty string"];
    if ("command" in f === "text" in f) return ["bad_request", "first needs a command or a text"];
    if ("command" in f) return typeof f.command === "string" && f.command.trim() ? undefined : ["bad_command", "empty command"];
    const images = f.images ?? [];
    if (!Array.isArray(images) || !images.every((i) => imageBlock(i))) return ["bad_images", "images must be base64 data URLs of type png, jpeg, gif or webp"];
    return typeof f.text === "string" && (f.text.trim() || images.length) ? undefined : ["bad_prompt", "empty prompt"];
  };
  /** Applies the start settings through the setters of the separate requests, then sends. Fails closed: never sent in another mode. */
  const startFirst = async (s: Session, msg: Msg<"session.create">, first: FirstSend): Promise<NonNullable<CreateResult["first"]>> => {
    try {
      if (msg.model !== undefined && msg.model !== s.info().model) await s.setModel(msg.model);
      if (first.agent && first.agent !== s.info().agent) await s.setAgent(first.agent);
      if (first.permissionMode !== s.info().permissionMode) await s.setPermissionMode(first.permissionMode);
      if (msg.effort !== undefined && msg.effort !== s.info().effort) await s.setEffort(msg.effort);
      const now = s.info();
      // OpenCode maps plan to its plan agent.
      if (now.permissionMode !== first.permissionMode && !(first.permissionMode === "plan" && isSupported(s.support.agents) && now.agent === "plan"))
        return { error: { code: "set_failed", message: "The permission mode was not applied; the message was not sent" } };
      const { err, reply } = "command" in first ? await bashOnce(s, first.command, first.once) : await promptOnce(s, first.text, first.images ?? [], first.once);
      return err ? { error: err } : { taken: true, ...((reply as PromptResult | undefined)?.local && { local: true as const }) };
    } catch (e) {
      return { error: { code: e instanceof UnsupportedError ? e.code : "set_failed", message: (e as Error).message } };
    }
  };
  const create = async (msg: Msg<"session.create">, r: Respond) => {
    const draft = typeof msg.draft === "string" && msg.draft ? msg.draft : undefined;
    const first = msg.first;
    if (first === undefined) {
      await createOnce(firstSend, undefined, draft, async () => void (await createOne(msg, r)));
      return;
    }
    const bad = badFirst(msg);
    if (bad) return r.fail(...bad);
    let taken: CreateResult | undefined;
    const reply = (res: unknown) => {
      const o = (res as CreateResult).first;
      if (o && "taken" in o) taken = res as CreateResult;
      r.reply(res);
    };
    const repeat = await createOnce(firstSend, `${msg.cwd}\0${first.once}`, draft, async () => (await createOne(msg, { ...r, reply }), taken));
    if (repeat) r.reply({ ...repeat, session: freshInfo(repeat.session) });
  };
  /** The session as it is now (a stored outcome holds the info of its own moment). */
  const freshInfo = (info: CreateResult["session"]) => ({ ...(sessions.get(info.id)?.info() ?? info), ...("assistant" in info && { assistant: true as const }) });
  const firstSendOf = async (msg: Msg<"session.firstSend">, r: Respond) => {
    if (typeof msg.cwd !== "string" || typeof msg.once !== "string") return r.fail("bad_request", "cwd and once must be strings");
    const res = await firstSend.sends.get(`${msg.cwd}\0${msg.once}`)?.catch(() => undefined);
    return r.reply(res ? { session: freshInfo(res.session) } : {});
  };
  const defaultMode = async (msg: Msg<"session.defaultMode">, r: Respond) => {
    const cwd = typeof msg.cwd === "string" && allowed(msg.cwd);
    if (!cwd) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    return r.reply({ mode: (await catalogues.byName(DEFAULT_ENGINE)?.startMode(cwd)) ?? "default" });
  };
  const commands = async (msg: Msg<"session.commands">, r: Respond) => {
    const cwd = typeof msg.cwd === "string" && allowed(msg.cwd);
    if (!cwd) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    try {
      const catalogue = catalogues.byName(msg.engine ?? DEFAULT_ENGINE);
      if (!catalogue) return r.fail("bad_request", `no engine ${msg.engine}`);
      return r.reply({ commands: await catalogue.commands(cwd) });
    } catch (e) {
      return r.fail("commands_failed", (e as Error).message);
    }
  };
  const agents = async (msg: Msg<"session.agents">, r: Respond) => {
    const cwd = typeof msg.cwd === "string" && allowed(msg.cwd);
    if (!cwd) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    try {
      if (typeof msg.sessionId === "string") {
        const s = await find(r, msg.sessionId);
        // An Engine whose `agents` is a gap has none to read: the web never asks (the chooser needs the flag).
        if (s && isSupported(s.support.agents)) void s.refreshAgents().catch(() => {});
      }
      const catalogue = catalogues.byName(msg.engine ?? DEFAULT_ENGINE);
      if (!catalogue) return r.fail("bad_request", `no engine ${msg.engine}`);
      return r.reply(await catalogue.agents(cwd));
    } catch (e) {
      return r.fail("agents_failed", (e as Error).message);
    }
  };
  const subscribe = async (msg: Msg<"session.subscribe">, r: Respond) => {
    // Before the first await: the page's order of asking, for the feed order (the lookups below finish in any order).
    const order = ++subscribeOrder;
    const known = parseKnown(msg.known);
    if (known === null) return r.fail("bad_request", `known must be an array of at most ${KNOWN_MAX} [part id, hash] string pairs (id <= ${KNOWN_ID_MAX}, hash <= ${KNOWN_HASH_MAX} characters)`);
    const span = perfMon.span("session.open");
    try {
      const s = await find(r, msg.sessionId, msg.background === true);
      const title = s && (await titleOf(s));
      if (!s || conn.ws.readyState !== conn.ws.OPEN) return;
      // The snapshot below is synchronous and reads the plan folders: warm the local settings files first.
      if (!localFilesCache.has(s.cwd)) await localFiles(s.cwd);
      if (conn.ws.readyState !== conn.ws.OPEN) return;
      // Only an explicit open (link, notification) adds the project; a reconnect resubscribe must not bring back a removed one.
      if (msg.addProject === true) addProject(s.cwd);
      unsubscribes.get(s.id)?.();
      // A plain subscribe holds the session's CLI (idle close) until it is released; `background` only follows.
      // An Aside is held by any subscriber: its popup is open (a reconnect resubscribes in the background otherwise).
      const hold = msg.background !== true || !!asideOf(s.id);
      const keep = (stop: () => void, release: () => void) => {
        if (hold) holds.set(s.id, (holds.get(s.id) ?? 0) + 1);
        unsubscribes.set(s.id, () => (stop(), release(), hold && unhold(s.id)));
      };
      // Different epoch: the client's seqs belong to an earlier daemon run, so replay everything.
      // Same epoch but ahead of the log: the session was dropped and restored in this run (its seq restarted); the client's seq means nothing, so snapshot.
      const since = msg.logEpoch === logEpoch && msg.sinceSeq <= s.seq() ? msg.sinceSeq : 0;
      // A shown tab (plain subscribe) is sent first when the link is slow.
      const shown = msg.background !== true;
      const from = typeof msg.from === "string" ? msg.from : undefined;
      // Paged, first subscribe or new epoch: a snapshot (last page) instead of the replay; reply, snapshot and subscribe in one synchronous step.
      // `known` (part hashes the page holds) only shrinks a snapshot reply: refs for the parts it already has (GH-771).
      const snapshotOf = (f: string | undefined) => (known ? s.snapshot(f, known) : s.snapshot(f));
      let snap = msg.paged === true && since === 0 ? snapshotOf(from) : undefined;
      // A paged view far behind (a reconnect after a long gap), shown or background, gets the latest page instead of the replay when that page does not
      // reach back to the client's last seq: the gap holds more than a page of turns (GH-1192). A giant current turn (the page starts before `since`) replays.
      if (!snap && msg.paged === true && since > 0 && s.countAfter(since) > 0) {
        const latest = s.latestPageStart();
        if (latest.older && latest.pos > since) snap = snapshotOf(undefined);
      }
      if (snap) {
        r.reply({ logEpoch, seq: snap.seq, session: s.info(), title: title!, snapshot: snap.snapshot, ...planDirsOf(s) });
        const stop = feeds.follow(s, snap.seq, shown, order);
        return keep(stop, mirror(s));
      }
      // A replay of a paged resubscribe: the latest heads go in the reply and the replay skips the superseded ones (GH-1192).
      const seq = s.seq();
      const catchUp = msg.paged === true && since > 0 ? { ...s.heads(), replayTo: s.replayEnd(since, seq) } : undefined;
      r.reply({ logEpoch, seq, session: s.info(), title: title!, ...(catchUp && { catchUp }), ...planDirsOf(s) });
      const stop = feeds.follow(s, since, shown, order, catchUp ? seq : 0);
      return keep(stop, mirror(s));
    } finally {
      span.end();
    }
  };
  const pageOrEdits = async (msg: Msg<"session.page" | "session.edits" | "session.artifacts">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (msg.logEpoch !== logEpoch) return r.fail("stale_epoch", "the daemon restarted since this view was loaded");
    if (typeof msg.before !== "string") return r.fail("bad_request", "before must be a part id");
    if (msg.type === "session.edits" || msg.type === "session.artifacts") {
      const parts = msg.type === "session.edits" ? s.edits(msg.before) : s.artifacts(msg.before);
      return parts ? r.reply({ parts }) : r.fail("unknown_cursor", `no part ${msg.before}`);
    }
    if (msg.until !== undefined && (typeof msg.until !== "string" || msg.until.length > 200)) return r.fail("bad_request", "until must be a string of at most 200 characters");
    const page = s.page(msg.before, msg.until);
    return page ? r.reply({ page }) : r.fail("unknown_cursor", `no part ${msg.before}`);
  };
  const sessionMedia = async (msg: Msg<"session.media">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (typeof msg.partId !== "string" || msg.partId.length > 200 || !Number.isInteger(msg.index) || msg.index < 0) return r.fail("bad_request", "partId must be a part id and index a non-negative integer");
    const dataUrl = s.media(msg.partId, msg.index);
    return dataUrl ? r.reply({ dataUrl }) : r.fail("unknown_media", `no media ${msg.index} in part ${msg.partId}`);
  };
  const artifactPreview = async (msg: Msg<"artifact.preview">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (typeof msg.partId !== "string" || msg.partId.length > 200) return r.fail("bad_request", "partId must be a part id");
    const f = s.artifactFile(msg.partId);
    if ("code" in f) return r.fail(f.code, f.message);
    const c = checkArtifact(f.path);
    if ("code" in c) return r.fail(c.code, c.message);
    const page = basename(c.path);
    // The project folder; the page's directory only when the page itself is in the project, in this session's upload folder or in this session's Claude scratchpad (a page elsewhere must not widen it).
    const cwdReal = real(s.cwd);
    const upReal = real(join(uploads.parent, msg.sessionId));
    const spReal = scratchpadRoot(s.cwd, msg.sessionId);
    const confine = [cwdReal, ...[cwdReal, upReal, spReal].filter((r) => r !== undefined && within(c.path, r)).map(() => dirname(c.path))].filter((d) => d !== undefined);
    const assets = new Map<string, { named: string; path: string; type: string }>();
    const unavailable = [...f.unavailable];
    for (const a of f.assets as ArtifactAsset[]) {
      const ac = a.key === page ? undefined : checkArtifact(a.path, "asset", confine);
      if (!ac || "code" in ac) unavailable.push(a.key);
      else assets.set(a.key, { named: a.path, path: ac.path, type: a.type });
    }
    const nonce = conn.nonceFor(`artifact\0${msg.sessionId}\0${msg.partId}`);
    media.set(nonce, { src: { kind: "artifact", named: f.path, path: c.path, page, confine, assets }, ws: conn.ws, used: Date.now() });
    return r.reply({ url: `/artifact/${nonce}/${encodeURIComponent(page)}?v=${c.mtime}`, size: c.size, mtime: c.mtime, title: f.title, ...(unavailable.length > 0 && { unavailable }), ...(conn.fromHub && { assets: assets.size }) });
  };
  /** The hub's read of a preview this side built (a side's artifact.preview): only on the hub's virtual connection, only the nonce this connection got. */
  const previewRead = async (msg: Msg<"preview.read">, r: Respond) => {
    if (!conn.fromHub) return r.fail("bad_request", "preview.read is for the hub only");
    const piece = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
    if (typeof msg.nonce !== "string" || typeof msg.key !== "string" || msg.key.length > 1000 || !piece(msg.offset) || !piece(msg.length) || msg.length > MEDIA_CHUNK) return r.fail("bad_request", `nonce and key must be strings, offset and length integers, length at most ${MEDIA_CHUNK}`);
    const e = media.get(msg.nonce);
    if (!e || e.ws !== conn.ws || (e.src.kind !== "artifact" && e.src.kind !== "page") || Date.now() - e.used >= MEDIA_TTL_MS) return r.fail("unknown_nonce", "no such preview");
    e.used = Date.now();
    const x = readArtifactPiece(e.src, msg.key, msg.offset, msg.length);
    return "code" in x ? r.fail(x.code, x.message) : r.reply(x);
  };
  const unsubscribe = async (msg: Msg<"session.unsubscribe">, r: Respond) => {
    // No find(): this must not restore a session.
    unsubscribes.get(msg.sessionId)?.();
    unsubscribes.delete(msg.sessionId);
    return r.reply({});
  };
  /** The facts `coldDecide` reads that need no Engine call, of one session (docs/spec.md "Quick compact" › "Cold cache"). */
  const coldBase = (s: Session): ColdBase => {
    const usage = s.contextUsage();
    return {
      canInPlace: !!s.info().capabilities?.quickCompactInPlace,
      block: s.compactBlock() ?? (queue.items(s.id).length ? "Queued input" : undefined),
      idleSince: s.idleSince(),
      ...(usage && { usage }),
      boundary: s.compactedSincePrompt(),
      coordinator: orchestration.waitingOnWorkers(s.id),
    };
  };
  /** Quick compact in place, then the held prompt: every outcome ends in the send, the prompt is never lost. */
  const compactThenSend = async (s: Session, text: string, images: string[], out: PromptResult) => {
    let skipped: string | undefined;
    const catalogue = catalogues.ownerOf(s.id, s);
    try {
      const res = catalogue ? await catalogue.quickCompact(s, { inPlaceOnly: true }) : { unavailable: "no engine for the session" };
      if ("unavailable" in res) skipped = res.unavailable;
      else out.compacted = { tokens: res.tokens, summarised: res.summarised };
    } catch (e) {
      skipped = (e as Error).message;
    }
    if (skipped !== undefined) out.compacted = { skipped };
    return sendPrompt(s, text, images, undefined, out);
  };
  const prompt = async (msg: Msg<"session.prompt">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    const images = msg.images ?? [];
    if (!Array.isArray(images) || !images.every((i) => imageBlock(i)))
      return r.fail("bad_images", "images must be base64 data URLs of type png, jpeg, gif or webp");
    if (typeof msg.text !== "string" || (!msg.text.trim() && !images.length)) return r.fail("bad_prompt", "empty prompt");
    const cold = msg.cold === "check" || msg.cold === "compact" || msg.cold === "send" ? msg.cold : undefined;
    // Before anything is cancelled: an offered prompt is not sent yet, the user may still decide.
    let compact = false;
    let refused: string | undefined;
    let offer: ColdOffer | undefined;
    // A command that compacts, clears or never reads the context gains nothing from a compact first (GH-1345).
    if (!skipsColdCheck(msg.text) && (cold === "compact" || (cold === "check" && appSettings.get().sessions.coldCacheCompact !== "never"))) {
      const d = await coldDecide(coldBase(s), () => catalogues.ownerOf(s.id, s)?.coldCache?.(s) ?? Promise.resolve(undefined), clock(), cold === "compact");
      // The user asked for the compact but it cannot run now: the prompt goes out and says why.
      if ("no" in d) refused = cold === "compact" ? d.no : undefined;
      else {
        if (cold === "check" && appSettings.get().sessions.coldCacheCompact === "ask") offer = d;
        else compact = true;
      }
    }
    if (offer) return r.reply({ cold: offer } satisfies PromptResult);
    const { err, reply } = await promptOnce(s, msg.text, images, msg.once, { compact, refused });
    return err ? r.fail(err.code, err.message) : r.reply(reply ?? {});
  };
  /** A prompt that is going out now, run once per `once` key. */
  const promptOnce = (s: Session, text: string, images: string[], once: unknown, { compact = false, refused }: { compact?: boolean; refused?: string } = {}) => {
    autoContinue.cancel(s.id);
    // The user went on working in a compacted source: archiving it later would surprise.
    compactArchive.cancel(s.id);
    return sendOnce(firstSend, s.id, once, async () => {
      const out: PromptResult = refused !== undefined ? { compacted: { skipped: refused } } : {};
      const e = compact ? await compactThenSend(s, text, images, out) : await sendPrompt(s, text, images, undefined, out);
      // A refused prompt keeps a usage-limit pause.
      if (!e) queue.release(s.id);
      return { err: e, reply: out };
    });
  };
  const enqueue = async (msg: Msg<"session.enqueue">, res: Respond) => {
    const s = await find(res, msg.sessionId);
    if (!s) return;
    const images = msg.images ?? [];
    if (!Array.isArray(images) || !images.every((i) => imageBlock(i)))
      return res.fail("bad_images", "images must be base64 data URLs of type png, jpeg, gif or webp");
    if (typeof msg.text !== "string" || (!msg.text.trim() && !images.length)) return res.fail("bad_prompt", "empty prompt");
    if (!s.isLive()) return res.fail("session_not_live", `session ${s.id} is ${s.info().state}`);
    const r = queue.enqueue(s.id, { text: msg.text, images });
    return typeof r === "string" ? res.reply({ itemId: r }) : res.fail(r.code, r.message);
  };
  const dequeue = async (msg: Msg<"session.dequeue">, r: Respond) => {
    // In memory only: a session not loaded has no queue, and find() would restore it from disk.
    const s = sessions.get(msg.sessionId);
    if (!s) return r.fail("unknown_item", "queued message not found (already sent?)");
    const item = queue.take(s.id, msg.itemId);
    briefDropped(s.id, item);
    outcomeDropped(item);
    // Delete on the announce chip = Cancel send: the Discussion is active again and the carried message comes back.
    const back = item?.discussion && !item.update ? discussionSendTaken(s.id, item.discussion) : undefined;
    return item ? r.reply({ text: back ?? item.text, images: item.images, ...(item.bash && { bash: true }) }) : r.fail("unknown_item", "queued message not found (already sent?)");
  };
  const sendQueued = async (msg: Msg<"session.sendQueued">, r: Respond) => {
    const s = sessions.get(msg.sessionId);
    if (!s || !queue.items(s.id).some((i) => i.id === msg.itemId)) return r.fail("unknown_item", "queued message not found (already sent?)");
    const queued = queue.items(s.id).find((i) => i.id === msg.itemId);
    const bash = queued?.bash;
    // A brief turn never steers into a running turn: Send now only while the session takes a prompt.
    if ((queued?.brief || queued?.outcome || queued?.discussion) && !s.takesQueued()) return r.fail("session_busy", queued.discussion ? "The discussion waits for the current turn to end" : queued.outcome ? "The outcome waits for the current turn to end" : "The brief waits for the current turn to end");
    const err = await queue.sendNow(s.id, msg.itemId);
    // A refused Send now (any reason) leaves a scheduled auto-continue alone.
    if (err) return r.fail(err.code, err.message);
    // A shell command does not end a usage-limit pause; only a prompt does (runBash cancelled the auto-continue).
    if (!bash) {
      autoContinue.cancel(s.id);
      queue.release(s.id);
    }
    return r.reply({});
  };
  const bash = async (msg: Msg<"session.bash">, res: Respond) => {
    const s = await find(res, msg.sessionId);
    if (!s) return;
    if (typeof msg.command !== "string" || !msg.command.trim()) return res.fail("bad_command", "empty command");
    const { err, reply } = await bashOnce(s, msg.command, msg.once);
    return err ? res.fail(err.code, err.message) : res.reply(reply ?? {});
  };
  /** A bash mode command, run once per `once` key. A send of the queue is in flight (a prompt awaiting its sync): the command goes behind it, in submit order. */
  const bashOnce = (s: Session, command: string, once: unknown) =>
    sendOnce(firstSend, s.id, once, async () => {
      const e = queue.sending(s.id) ? { code: "session_busy", message: "queue sending" } : await runBash(s, command);
      if (e?.code === "session_busy" || e?.code === "external_turn") {
        const q = queue.enqueue(s.id, { text: command.trim(), images: [], bash: true });
        return typeof q === "string" ? { reply: { itemId: q } } : { err: q };
      }
      return { err: e, reply: {} };
    });
  const setModel = async (msg: Msg<"session.setModel">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (!isModel(msg.model)) return r.fail("bad_model", "model must be a non-empty string");
    if (!s.isLive()) return r.fail("session_not_live", `session ${s.id} is ${s.info().state}`);
    try {
      await s.setModel(msg.model);
    } catch (e) {
      return r.fail("set_model_failed", (e as Error).message);
    }
    return r.reply({ session: s.info() });
  };
  const setAgent = async (msg: Msg<"session.setAgent">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (typeof msg.agent !== "string" || !msg.agent || msg.agent.length > 200) return r.fail("bad_agent", "agent must be a non-empty string");
    if (!s.isLive()) return r.fail("session_not_live", `session ${s.id} is ${s.info().state}`);
    try {
      await s.setAgent(msg.agent);
    } catch (e) {
      return r.fail(e instanceof UnsupportedError ? e.code : "set_failed", (e as Error).message);
    }
    return r.reply({ session: s.info() });
  };
  const knownMode = (mode: PermissionMode) => PERMISSION_MODES.includes(mode) || catalogues.all.some((c) => c.engine.capabilities.permissionModes.includes(mode));
  const setModeOrEffort = async (msg: Msg<"session.setPermissionMode" | "session.setEffort">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (msg.type === "session.setPermissionMode" && !knownMode(msg.mode)) return r.fail("bad_mode", `unknown permission mode ${msg.mode}`);
    if (msg.type === "session.setEffort" && !EFFORTS.includes(msg.effort)) return r.fail("bad_effort", `unknown effort ${msg.effort}`);
    try {
      await (msg.type === "session.setPermissionMode" ? s.setPermissionMode(msg.mode) : s.setEffort(msg.effort));
    } catch (e) {
      return r.fail("set_failed", (e as Error).message);
    }
    // An Aside stops being read-only with a mode change; the next CLI start has the editing tools.
    if (msg.type === "session.setPermissionMode" && settings.get(s.id)?.readOnly) {
      saveSettings(() => settings.set(s.id, { readOnly: undefined }, ["readOnly"]));
      // The running CLI has no editing tools: replaced now, or once its turn and background work end (GH-146).
      try {
        if (s.live()) s.restartQuery();
      } catch {
        s.staleLogin = true;
      }
    }
    return r.reply({ session: s.info() });
  };
  const upload = async (msg: Msg<"fs.upload">, r: Respond) => {
    if (typeof msg.data !== "string" || typeof msg.name !== "string") return r.fail("bad_upload", "name and data (base64) required");
    let owner: string | undefined;
    if (msg.sessionId !== undefined) {
      if (typeof msg.sessionId !== "string" || !SESSION_DIR.test(msg.sessionId) || deleting.has(msg.sessionId) || !(await locate(msg.sessionId)))
        return r.fail("unknown_session", "no such session");
      // After /clear the heir's CLI still reads its parent's folder: the file goes where the CLI can read it.
      owner = uploadOwnerOf(msg.sessionId);
    } else if (msg.draft !== undefined) {
      owner = uploads.ownerOfDraft(msg.draft);
      if (!owner) return typeof msg.draft === "string" && uploads.draftClaimed(msg.draft) ? r.fail("draft_claimed", "draft already used; use a new draft or the sessionId") : r.fail("bad_upload", "draft must be 64 hex characters");
    } else return r.fail("bad_upload", "sessionId or draft required; reload the page");
    const buf = Buffer.from(msg.data, "base64");
    if (buf.length > MAX_UPLOAD_BYTES) return r.fail("too_large", `larger than ${MAX_UPLOAD_BYTES} bytes: ${msg.name}`);
    try {
      const path = uploads.store(owner, msg.name, buf);
      clearSearchCache();
      return r.reply({ path });
    } catch (err) {
      return r.fail("fs_error", String(err));
    }
  };
  // ---- GH-725 Continue on another Side (docs/spec.md "Continue on another Side") ----
  /** The handoff turn: the tagged prompt goes through the queue like a brief (it waits behind a usage-limit pause). The web app derives the handoff from the parts. */
  const handoff = async (msg: Msg<"session.handoff">, r: Respond) => {
    if (typeof msg.sessionId !== "string" || (msg.to !== undefined && (typeof msg.to !== "string" || msg.to.length > 100))) return r.fail("bad_request", "sessionId and to must be strings");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    const link = settings.get(s.id);
    if (link?.readOnly || link?.ownerId || link?.inlineOf || link?.forkOf || link?.assistant) return r.fail("bad_request", "Continue on Side is not available for this session");
    if (s.info().state !== "idle" || s.externalTurnRunning()) return r.fail("session_busy", "Wait for the turn to finish.");
    const id = randomBytes(6).toString("hex");
    const res = queue.enqueue(s.id, { text: handoffPrompt(id, { side: msg.to?.trim() || "another Side" }), images: [], handoff: id });
    if (typeof res !== "string") return r.fail(res.code, res.message);
    queue.setNotLive(s.id, !s.isLive());
    return r.reply({ id });
  };
  /** The outgoing link of the source session; shown as a card in its transcript. */
  const continued = async (msg: Msg<"session.continued">, r: Respond) => {
    if (typeof msg.sessionId !== "string" || typeof msg.handoffId !== "string" || !HANDOFF_ID.test(msg.handoffId) || !linkOk(msg.to)) return r.fail("bad_request", "sessionId, handoffId and to must be a session, a handoff id and a link");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    const old = cleanLinks(settings.get(s.id)?.continuedTo) ?? {};
    const to = { sessionId: msg.to.sessionId, side: msg.to.side, sideLabel: msg.to.sideLabel, cwd: msg.to.cwd, ...(msg.to.title !== undefined && { title: msg.to.title }), at: msg.to.at };
    const next = cleanLinks({ ...old, [msg.handoffId]: to }) ?? { [msg.handoffId]: to };
    try {
      saveSettings(() => settings.set(s.id, { continuedTo: next }, ["continuedTo"]));
    } catch (e) {
      return r.fail("save_failed", (e as Error).message);
    }
    broadcast({ type: "sessions.changed" });
    return r.reply({});
  };
  /** The files of this session's upload folder for the new session on another Side. */
  const exportUploads = async (msg: Msg<"uploads.export">, r: Respond) => {
    if (typeof msg.sessionId !== "string" || !Array.isArray(msg.paths) || msg.paths.length > 200 || !msg.paths.every((p) => typeof p === "string" && p.length <= 4096)) return r.fail("bad_request", "sessionId and paths must be a session and at most 200 paths");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    const owner = uploadOwnerOf(s.id);
    if (!SESSION_DIR.test(owner)) return r.reply({ files: [], skipped: msg.paths.map((path) => ({ path, why: "outside" as const })) } satisfies UploadsExportResult);
    const { files, skipped } = uploads.exportFiles(owner, msg.paths, CONTINUE_EXPORT_FILES, MAX_UPLOAD_BYTES);
    return r.reply({ files: files.map((f) => ({ path: f.path, name: f.name, data: f.data.toString("base64") })), skipped } satisfies UploadsExportResult);
  };
  const cancelContinue = async (msg: Msg<"session.cancelContinue">, r: Respond) => {
    // No find(): a cancel must not restore a session.
    autoContinue.cancel(msg.sessionId);
    return r.reply({});
  };
  const clearInterrupted = async (msg: Msg<"session.clearInterrupted">, r: Respond) => {
    // No find(): a dismiss must not restore a session.
    if (turnMarks.clear(msg.sessionId)) broadcast({ type: "sessions.changed" });
    return r.reply({});
  };
  const interrupt = async (msg: Msg<"session.interrupt">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    try {
      await s.interrupt();
    } catch (e) {
      return r.fail("interrupt_failed", (e as Error).message);
    }
    return r.reply({});
  };
  const stopSubagent = async (msg: Msg<"session.stopSubagent">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    try {
      if (!(await s.stopSubagent(msg.subagentId))) return r.fail("unknown_subagent", "no running subagent run with that ID");
    } catch (e) {
      return r.fail("stop_failed", (e as Error).message);
    }
    return r.reply({});
  };
  const backgroundShell = async (msg: Msg<"session.backgroundShell">, r: Respond) => {
    if (typeof msg.toolUseId !== "string") return r.fail("bad_request", "toolUseId required");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    try {
      if (!(await s.backgroundShell(msg.toolUseId))) return r.fail("unknown_shell", "no foreground Bash call with that ID runs");
    } catch (e) {
      return r.fail("background_failed", (e as Error).message);
    }
    return r.reply({});
  };
  const allowDenied = async (msg: Msg<"session.allowDenied">, r: Respond) => {
    if (typeof msg.toolUseId !== "string") return r.fail("bad_request", "toolUseId required");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (!s.isLive()) return r.fail("session_not_live", `session ${s.id} is ${s.info().state}`);
    // Like sendPrompt: the follow-up continues after the terminal CLI's turns.
    if (s.info().state === "idle") await s.sync();
    if (s.externalTurnRunning()) return r.fail("external_turn", "A terminal CLI turn is running in this session");
    try {
      s.allowDenied(msg.toolUseId);
    } catch (e) {
      return e instanceof DeniedRetryError ? r.fail(e.code, e.message) : r.fail("prompt_failed", (e as Error).message);
    }
    autoContinue.cancel(s.id);
    queue.release(s.id);
    return r.reply({});
  };
  const localSettingsFileOf = async (msg: Msg<"session.localSettingsFile">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    return r.reply({ file: await localSettingsFile(s.cwd) });
  };
  const alwaysAllowDenied = async (msg: Msg<"session.alwaysAllowDenied">, r: Respond) => {
    if (typeof msg.toolUseId !== "string") return r.fail("bad_request", "toolUseId required");
    if (msg.scope !== "session" && msg.scope !== "local") return r.fail("bad_request", "scope must be session or local");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (!s.isLive()) return r.fail("session_not_live", `session ${s.id} is ${s.info().state}`);
    if (s.info().state === "idle") await s.sync();
    if (s.externalTurnRunning()) return r.fail("external_turn", "A terminal CLI turn is running in this session");
    try {
      await s.alwaysAllowDenied(msg.toolUseId, msg.scope);
    } catch (e) {
      return e instanceof DeniedRetryError ? r.fail(e.code, e.message) : r.fail("prompt_failed", (e as Error).message);
    }
    autoContinue.cancel(s.id);
    queue.release(s.id);
    return r.reply({});
  };
  const shellOutput = async (msg: Msg<"session.shellOutput">, res: Respond) => {
    if (typeof msg.toolUseId !== "string") return res.fail("bad_request", "toolUseId required");
    const s = await find(res, msg.sessionId);
    if (!s) return;
    let r;
    try {
      r = await s.shellOutput(msg.toolUseId);
    } catch (e) {
      return res.fail("no_output", (e as Error).message);
    }
    return r ? res.reply(r) : res.fail("no_output", "Output is not available");
  };
  const stopShell = async (msg: Msg<"session.stopShell">, r: Respond) => {
    if (typeof msg.toolUseId !== "string") return r.fail("bad_request", "toolUseId required");
    const s = await find(r, msg.sessionId);
    if (!s) return;
    try {
      if (!(await s.stopShell(msg.toolUseId))) return r.fail("unknown_shell", "no running shell with that ID");
    } catch (e) {
      return r.fail("stop_failed", (e as Error).message);
    }
    return r.reply({});
  };
  const permissionRespond = async (msg: Msg<"permission.respond">, r: Respond) => {
    if (typeof msg.requestId !== "string" || !["allow", "allow_always", "deny"].includes(msg.decision))
      return r.fail("bad_request", "requestId and decision (allow, allow_always, deny) required");
    if (msg.ruleIndex !== undefined && !Number.isInteger(msg.ruleIndex)) return r.fail("bad_request", "ruleIndex must be an integer");
    if (msg.message !== undefined && typeof msg.message !== "string") return r.fail("bad_request", "message must be a string");
    const u = msg.updatedInput as unknown;
    if (u !== undefined && (typeof u !== "object" || u === null || Array.isArray(u))) return r.fail("bad_request", "updatedInput must be an object");
    // requestIds are UUIDs unique across sessions; the first answer from any tab wins.
    const settled = [...sessions.values()].some((s) => s.respond(msg.requestId, msg));
    return r.reply({ settled });
  };
  const questionRespond = async (msg: Msg<"question.respond">, r: Respond) => {
    const { answers } = msg;
    if (typeof msg.requestId !== "string" || typeof answers !== "object" || !answers || Object.values(answers).some((v) => typeof v !== "string"))
      return r.fail("bad_request", "requestId and answers (question text -> string) required");
    const { choices } = msg;
    // Each list is the chosen labels and the Other text: bounded like the answers a user can type.
    if (choices !== undefined && (typeof choices !== "object" || !choices || Array.isArray(choices) || Object.values(choices).some((l) => !Array.isArray(l) || l.length > 50 || l.some((v) => typeof v !== "string" || v.length > 10_000))))
      return r.fail("bad_request", "choices must map a question text to at most 50 strings");
    const settled = [...sessions.values()].some((s) => s.answer(msg.requestId, answers, choices));
    return r.reply({ settled });
  };
  const modelsList = async (msg: Msg<"models.list">, r: Respond) => {
    try {
      const catalogue = catalogues.byName(msg.engine ?? DEFAULT_ENGINE);
      if (!catalogue) return r.fail("bad_request", `no engine ${msg.engine}`);
      const cwd = msg.cwd === undefined ? undefined : allowed(msg.cwd);
      if (msg.cwd !== undefined && !cwd) return r.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
      return r.reply({ models: await catalogue.models(cwd) });
    } catch (e) {
      return r.fail("models_failed", (e as Error).message);
    }
  };
  const listSessions = async (msg: Msg<"session.list">, r: Respond) => {
    // `since` (even empty) = the page understands versions; the hub's own calls send none and get the plain list.
    return r.reply(typeof msg.since === "string" ? listVersions.encode(await list(), msg.since) : await list());
  };
  const idsOf = async (_msg: Msg<"session.ids">, r: Respond) => {
    return r.reply({ ids: await sessionIds() } satisfies SessionIdsResult);
  };
  const readText = async (msg: Msg<"session.read">, r: Respond) => {
    const int = (v: unknown, min: number, max: number) => v === undefined || (Number.isInteger(v) && (v as number) >= min && (v as number) <= max);
    if (typeof msg.sessionId !== "string" || !int(msg.lastN, 1, 200) || !int(msg.offset, 0, Number.MAX_SAFE_INTEGER) || (msg.part !== undefined && typeof msg.part !== "string")) return r.fail("bad_request", "sessionId, lastN 1 to 200, part, offset");
    const link = settings.get(msg.sessionId);
    if (link?.assistant || link?.ownerId) return r.fail("unknown_session", `no session ${msg.sessionId}`);
    const s = await find(r, msg.sessionId, true); // background: does not hold the CLI
    if (!s) return;
    try {
      return r.reply(readSession(s, msg));
    } catch (e) {
      if (e instanceof ToolError) return r.fail("bad_request", e.message);
      throw e;
    }
  };
  const projectOpen = async (msg: Msg<"project.open">, r: Respond) => {
    const cwd = allowed(msg.cwd);
    if (!cwd || !statSync(cwd).isDirectory()) return r.fail("cwd_not_allowed", `not a directory inside the allowlisted roots: ${msg.cwd}`);
    try {
      projects.open(cwd);
    } catch (err) {
      return r.fail("fs_error", String(err));
    }
    // Other connected clients refresh their project list.
    broadcast({ type: "sessions.changed" });
    return r.reply({ cwd });
  };
  const projectRemove = async (msg: Msg<"project.remove">, r: Respond) => {
    if (typeof msg.cwd !== "string" || !isAbsolute(msg.cwd)) return r.fail("bad_cwd", "cwd must be an absolute path");
    try {
      projects.remove(msg.cwd);
    } catch (err) {
      return r.fail("fs_error", String(err));
    }
    broadcast({ type: "sessions.changed" });
    return r.reply({});
  };
  const back = async (msg: Msg<"back.set" | "back.done" | "back.brief">, res: Respond) => {
    if (typeof msg.sessionId !== "string" || typeof msg.partId !== "string") return res.fail("bad_request", "sessionId and partId must be strings");
    const s = await find(res, msg.sessionId);
    if (!s) return;
    const marks = appSettings.get().back.marks;
    if (msg.type === "back.done") {
      // Existing mark or not: Done is idempotent. A queued brief leaves the queue; a running one ends into nothing.
      dropQueuedBrief(s.id, msg.partId);
      try {
        appSettings.changeMarks((m) => {
          const list = m[s.id]?.filter((x) => x.partId !== msg.partId);
          if (list?.length) m[s.id] = list;
          else delete m[s.id];
        });
      } catch (e) {
        return res.fail("save_failed", (e as Error).message);
      }
      broadcastSettings();
      return res.reply({});
    }
    if (msg.type === "back.brief") {
      const m = findMark(marks, s.id, msg.partId);
      if (!m) return res.fail("unknown_mark", "no such mark");
      if (m.briefState === "queued" || m.briefState === "running") return res.fail("brief_busy", "a brief is already being written");
      await startBrief(s, msg.partId, !!m.brief);
      return res.reply({});
    }
    const bad = checkSet(msg);
    if (bad) return res.fail("bad_request", bad);
    const exists = !!findMark(marks, s.id, msg.partId);
    if (!exists && marksTotal(marks) >= BACK_MARKS_MAX) return res.fail("too_many_marks", `at most ${BACK_MARKS_MAX} marks`);
    let isNew = false;
    try {
      appSettings.changeMarks((m) => {
        const list = (m[s.id] ??= []);
        const r = upsertMark(list, msg as { partId: string; title: string }, clock());
        isNew = r.isNew;
        // In the same write: the first settings_changed already shows the pending brief, not the fallback.
        if (isNew) r.mark.briefState = "queued";
      });
    } catch (e) {
      return res.fail("save_failed", (e as Error).message);
    }
    broadcastSettings();
    if (isNew) void startBrief(s, msg.partId, false).catch((e) => briefFailed(s.id, msg.partId, (e as Error).message));
    return res.reply({});
  };
  // ---- Discussion mode (docs/spec.md "Discussion mode") ----
  const changeDiscussions = (fn: (all: Record<string, Discussion[]>) => void) => appSettings.changeDiscussions(fn);
  const discussionsOf = () => appSettings.get().discussion.byOwner;
  /** Deletes a Point's Aside session (its link too when the session is already gone). */
  const dropPointSession = async (sessionId: string) => {
    const err = await deleteSessionById(sessionId, true).catch((e: Error) => ({ code: "delete_failed", message: e.message }));
    if (err?.code === "unknown_session") saveSettings(() => settings.delete([sessionId]));
    else if (err) console.error(`point session ${sessionId}: delete failed: ${err.message}`);
  };
  const discussion = async (msg: Msg<DiscussionType>, res: Respond) => {
    if (typeof msg.sessionId !== "string") return res.fail("bad_request", "sessionId must be a string");
    const owner = await find(res, msg.sessionId);
    if (!owner) return;
    const ownerId = owner.id;
    const fail = (e: unknown) => res.fail("save_failed", (e as Error).message);
    if (msg.type === "discussion.point") {
      const bad = checkPoint(msg);
      if (bad) return res.fail("bad_request", bad);
      const open = openOf(discussionsOf(), ownerId);
      if (open && open.partId !== msg.partId) return res.fail("discussion_active", "this session has a discussion on another reply");
      if (open && open.points.length >= DISCUSSION_POINTS_MAX) return res.fail("too_many_points", `at most ${DISCUSSION_POINTS_MAX} points`);
      if (!open && discussionsTotal(discussionsOf()) >= DISCUSSION_MAX) return res.fail("too_many_points", `at most ${DISCUSSION_MAX} discussions`);
      const pointId = randomUUID().slice(0, 8);
      const text = msg.text.trim();
      const out = await spawnAside(owner, text.split("\n")[0]!.trim().slice(0, 80), pointFrame(pointId, msg.anchor, msg.reply, text), { pointOf: pointId });
      if ("code" in out) return res.fail(out.code, out.message);
      const point = newPoint(pointId, out.session.id, msg.anchor, text, clock(), out.from);
      let found: Discussion | undefined;
      let conflict: string | undefined;
      try {
        changeDiscussions((all) => {
          const list = (all[ownerId] ??= []);
          let d = list.find((x) => x.state === "active");
          if (d && (d.partId !== msg.partId || d.points.length >= DISCUSSION_POINTS_MAX)) return void (conflict = "discussion_active");
          if (!d) list.push((d = { id: randomUUID().slice(0, 8), partId: msg.partId, at: clock(), title: msg.title, state: "active", points: [] }));
          d.points.push(point);
          found = d;
        });
      } catch (e) {
        conflict = (e as Error).message;
      }
      if (!found) {
        await dropPointSession(out.session.id);
        return conflict === "discussion_active" ? res.fail("discussion_active", "this session has a discussion on another reply") : fail(new Error(conflict ?? "save failed"));
      }
      broadcastSettings();
      return res.reply({ discussion: found, point, session: out.session, from: out.from } satisfies DiscussionPointResult);
    }
    if (typeof msg.id !== "string") return res.fail("bad_request", "id must be a string");
    const dOf = () => discussionsOf()[ownerId]?.find((x) => x.id === msg.id);
    const d0 = dOf();
    if (!d0) return res.fail("unknown_discussion", "no such discussion");
    if (msg.type === "discussion.end") {
      const bad = checkCarry(msg.carry);
      if (bad) return res.fail("bad_request", bad);
      const err = await endDiscussion(owner, msg.id, msg.carry);
      return err ? res.fail(err.code, err.message) : res.reply({});
    }
    if (msg.type === "discussion.update") {
      const err = updateDiscussion(owner, msg.id);
      return err ? res.fail(err.code, err.message) : res.reply({});
    }
    if (msg.type === "discussion.cancelSend") {
      const out = cancelDiscussionSend(ownerId, msg.id);
      return "ok" in out ? res.reply({ ...(out.carry && { carry: out.carry }) }) : res.fail(out.code, out.message);
    }
    if (msg.type === "discussion.cancel") {
      dropDiscussionItem(ownerId, msg.id);
      const sessionIds = d0.points.map((p) => p.sessionId);
      try {
        changeDiscussions((all) => void (all[ownerId] = (all[ownerId] ?? []).filter((x) => x.id !== msg.id)));
      } catch (e) {
        return fail(e);
      }
      broadcastSettings();
      await Promise.all(sessionIds.map(dropPointSession));
      return res.reply({});
    }
    const pointId = (msg as { pointId?: unknown }).pointId;
    if (typeof pointId !== "string" || !d0.points.some((p) => p.id === pointId)) return res.fail("unknown_point", "no such point");
    const edit = (fn: (p: DiscussionPoint, d: Discussion) => void) => {
      changeDiscussions((all) => {
        const d = all[ownerId]?.find((x) => x.id === msg.id);
        const p = d?.points.find((x) => x.id === pointId);
        if (d && p) fn(p, d);
      });
      broadcastSettings();
      // A waiting send (state `ending`) re-checks: this edit may have settled the last Point.
      queue.refresh(ownerId);
    };
    try {
      if (msg.type === "discussion.skip") {
        if (typeof msg.skipped !== "boolean") return res.fail("bad_request", "skipped must be a boolean");
        edit((p) => {
          if (msg.skipped) p.status = "skipped";
          else if (p.status === "skipped") p.status = p.outcome ? "done" : "open";
        });
      } else if (msg.type === "discussion.outcome") {
        if (typeof msg.outcome !== "string" || !msg.outcome.trim() || msg.outcome.length > DISCUSSION_OUTCOME_MAX) return res.fail("bad_request", `outcome must be 1 to ${DISCUSSION_OUTCOME_MAX} characters`);
        edit((p) => ((p.outcome = msg.outcome.trim()), (p.outcomeAt = clock()), (p.status = "done"), delete p.error));
      } else if (msg.type === "discussion.deletePoint") {
        const sessionId = d0.points.find((p) => p.id === pointId)!.sessionId;
        changeDiscussions((all) => {
          const d = all[ownerId]?.find((x) => x.id === msg.id);
          if (!d) return;
          d.points = d.points.filter((p) => p.id !== pointId);
          if (!d.points.length && d.state === "active") all[ownerId] = all[ownerId]!.filter((x) => x !== d);
        });
        broadcastSettings();
        queue.refresh(ownerId);
        await dropPointSession(sessionId);
      } else if (msg.type === "discussion.done") {
        const p = d0.points.find((x) => x.id === pointId)!;
        if (p.status === "summarizing") return res.fail("discussion_busy", "the outcome is already being written");
        const ps = await find(res, p.sessionId);
        if (!ps) return;
        await startOutcome(ps, pointId);
      } else return res.fail("discussion_unsupported", "not available yet");
    } catch (e) {
      return fail(e);
    }
    return res.reply({});
  };
  const renameOrArchive = async (msg: Msg<"session.rename" | "session.archive">, r: Respond) => {
    const title = msg.type === "session.rename" && typeof msg.title === "string" ? msg.title.trim() : "";
    // 200: the web title input's maxLength.
    if (msg.type === "session.rename" && (!title || title.length > 200)) return r.fail("bad_title", "title must be 1 to 200 characters");
    if (msg.type === "session.archive" && typeof msg.archived !== "boolean") return r.fail("bad_request", "archived must be a boolean");
    const at = await locate(msg.sessionId);
    if (!at) return r.fail("unknown_session", `no session ${msg.sessionId}`);
    if (msg.type === "session.archive") compactArchive.cancel(msg.sessionId);
    try {
      const owner = catalogues.ownerOf(msg.sessionId, at.live);
      if (msg.type === "session.rename") await owner?.rename(msg.sessionId, at.cwd, title);
      else await owner?.archive(msg.sessionId, at.cwd, msg.archived);
    } catch (e) {
      // A session with no prompt yet has no transcript to write to.
      return r.fail(`${msg.type.slice("session.".length)}_failed`, (e as Error).message);
    }
    broadcast({ type: "sessions.changed" });
    return r.reply({});
  };
  const del = async (msg: Msg<"session.delete">, r: Respond) => {
    const err = await deleteSessionById(msg.sessionId);
    return err ? r.fail(err.code, err.message) : r.reply({});
  };
  /** Forks `owner` into an Aside, saves its link (`extra`: more link fields) and sends `prompt`: the session and the id of the prompt's user_text, or the failure. */
  async function spawnAside(owner: Session, title: string, prompt: string, extra: { pointOf?: string } = {}): Promise<{ session: ReturnType<Session["info"]>; from: string } | { code: string; message: string }> {
    const catalogue = catalogues.ownerOf(owner.id, owner);
    if (!catalogue) return { code: "aside_failed", message: `no engine for session ${owner.id}` };
    let id: string | undefined;
    try {
      const fork = await catalogue.forkForAside(owner, title);
      if ("unavailable" in fork) return { code: "aside_unavailable", message: fork.unavailable };
      id = fork.id;
      const oi = owner.info();
      // Right after the fork, no await between: a list scan reads the link after its transcript scan.
      saveSettings(() => settings.set(id!, { ownerId: owner.id, ...(!fork.mode && { readOnly: true }), port: port(), model: oi.model, permissionMode: fork.mode ?? "default", effort: oi.effort, ...inheritSchedule(owner.id), ...extra }));
      const s = await findSession(id);
      if (!s) throw new Error("the fork could not be restored");
      // As sendPrompt does: refused, the fork goes and the text stays with the user.
      await s.ready(prompt, []);
      const from = s.prompt(prompt) ?? "";
      return { session: s.info(), from };
    } catch (e) {
      if (id) {
        const err = await deleteSessionById(id, true).catch(() => undefined);
        if (err?.code === "unknown_session" || !(await locate(id))) saveSettings(() => settings.delete([id!]));
      }
      return { code: "aside_failed", message: (e as Error).message };
    }
  }
  const asideOpen = async (msg: Msg<"aside.open">, r: Respond) => {
    if (typeof msg.text !== "string" || !msg.text.trim()) return r.fail("bad_prompt", "text must be a non-empty string");
    const owner = await find(r, msg.sessionId);
    if (!owner) return;
    const text = msg.text.trim();
    const title = text.split("\n")[0]!.trim().slice(0, 80);
    const out = await spawnAside(owner, title, text);
    return "code" in out ? r.fail(out.code, out.message) : r.reply({ session: out.session, title, from: out.from } satisfies AsideOpenResult);
  };
  /** `/share` and `/unshare` (GH-1310): OpenCode's share link of the session. */
  const share = async (msg: Msg<"session.share">, r: Respond) => {
    if (typeof msg.on !== "boolean") return r.fail("bad_request", "on must be a boolean");
    const at = await locate(msg.sessionId);
    if (!at) return r.fail("unknown_session", `no session ${msg.sessionId}`);
    const owner = catalogues.ownerOf(msg.sessionId, at.live);
    if (!owner?.share) return r.fail("share_unsupported", "This engine cannot share a session");
    try {
      const url = await owner.share(msg.sessionId, at.cwd, msg.on);
      return r.reply({ ...(url && { url }) } satisfies SessionShareResult);
    } catch (e) {
      return r.fail((e as { code?: string }).code === "share_unsupported" ? "share_unsupported" : "share_failed", (e as Error).message);
    }
  };
  /** `/fork` (GH-1310): a new session with the history before a message, the settings of the source; allowed while a turn runs (the stored messages are copied). */
  const fork = async (msg: Msg<"session.fork">, r: Respond) => {
    const source = await find(r, msg.sessionId);
    if (!source) return;
    if (msg.messageId !== undefined && typeof msg.messageId !== "string") return r.fail("bad_request", "messageId must be a string");
    const catalogue = catalogues.ownerOf(source.id, source);
    if (!catalogue?.fork) return r.fail("fork_unavailable", "This engine cannot fork a session");
    let id: string | undefined;
    try {
      const res = await catalogue.fork(source, msg.messageId ? { before: msg.messageId } : undefined);
      if ("unavailable" in res) return r.fail("fork_unavailable", res.unavailable);
      id = res.id;
      const oi = source.info();
      saveSettings(() => settings.set(id!, { port: port(), model: oi.model, permissionMode: oi.permissionMode, effort: oi.effort, ...(oi.agent && { agent: oi.agent }), ...inheritSchedule(source.id) }));
      const s = await findSession(id);
      if (!s) throw new Error("the new session could not be restored");
      broadcast({ type: "sessions.changed" });
      return r.reply({ session: s.info() } satisfies SessionForkResult);
    } catch (e) {
      if (id) {
        const err = await deleteSessionById(id, true).catch(() => undefined);
        if (err?.code === "unknown_session" || !(await locate(id))) saveSettings(() => settings.delete([id!]));
      }
      return r.fail("fork_failed", (e as Error).message);
    }
  };
  const quickCompact = async (msg: Msg<"session.quickCompact">, r: Respond) => {
    const source = await find(r, msg.sessionId);
    if (!source) return;
    const catalogue = catalogues.ownerOf(source.id, source);
    if (!catalogue) return r.fail("quick_compact_failed", `no engine for session ${source.id}`);
    // The digest is read while the turn writes: it would miss the turn, and the workers would move under a running coordinator.
    const state = source.info().state;
    if (state === "running" || state === "needs_input" || source.externalTurnRunning()) return r.fail("quick_compact_busy", "Turn running");
    let id: string | undefined;
    try {
      const res = await catalogue.quickCompact(source);
      if ("unavailable" in res) return r.fail("quick_compact_unavailable", res.unavailable);
      // In place: the session keeps its ID and its workers; nothing to create or hand over.
      if (res.id === source.id) return r.reply({ session: source.info(), tokens: res.tokens, summarised: res.summarised } satisfies QuickCompactResult);
      id = res.id;
      const oi = source.info();
      // Right after the creation, no await between: a list scan reads the link after its transcript scan.
      saveSettings(() => settings.set(id!, { port: port(), model: oi.model, permissionMode: oi.permissionMode, effort: oi.effort, ...(oi.agent && { agent: oi.agent }), ...inheritSchedule(source.id) }));
      const s = await findSession(id);
      if (!s) throw new Error("the new session could not be restored");
      // Workers, queued events and the server's binding follow the user to the new session, as after /clear (orchestration "/clear").
      // A prompt sent while the digest was built may have started a turn: the workers must not move under it.
      const now = source.info().state;
      if (now === "running" || now === "needs_input" || source.externalTurnRunning()) throw Object.assign(new Error("Turn running"), { code: "quick_compact_busy" });
      orchestration.handOver(source.id, id, true);
      void scheduler.sessionMoved(source.id, id).catch((e) => console.error(`session ${source.id}: moving its scheduled tasks failed:`, e));
      // Never throws: an archive failure must not delete the new session.
      const archived = await compactArchive.settle(source);
      broadcast({ type: "sessions.changed" });
      return r.reply({ session: s.info(), tokens: res.tokens, summarised: res.summarised, ...(res.fallback && { fallback: res.fallback }), ...(archived && { source: archived }) } satisfies QuickCompactResult);
    } catch (e) {
      if (id) {
        const err = await deleteSessionById(id, true).catch(() => undefined);
        if (err?.code === "unknown_session" || !(await locate(id))) saveSettings(() => settings.delete([id!]));
      }
      return r.fail((e as { code?: string }).code === "quick_compact_busy" ? "quick_compact_busy" : "quick_compact_failed", (e as Error).message);
    }
  };
  const asideClose = async (msg: Msg<"aside.close">, r: Respond) => {
    if (typeof msg.sessionId !== "string" || !asideOf(msg.sessionId)) return r.fail("not_an_aside", "this session is not an aside");
    const err = await deleteSessionById(msg.sessionId, true);
    if (err?.code === "unknown_session") return saveSettings(() => settings.delete([msg.sessionId])), r.reply({});
    // The fork stays (deleted at the next start): the reason is in the log, not only in the page's banner.
    if (err) console.error(`aside ${msg.sessionId}: close failed: ${err.message}`);
    return err ? r.fail(err.code, err.message) : r.reply({});
  };
  const asideKeep = async (msg: Msg<"aside.keep">, r: Respond) => {
    // `deleting`: with its owner; it can no longer be kept.
    if (typeof msg.sessionId !== "string" || !asideOf(msg.sessionId) || deleting.has(msg.sessionId)) return r.fail("not_an_aside", "this session is not an aside");
    saveSettings(() => settings.set(msg.sessionId, { ownerId: undefined }, ["ownerId"]));
    broadcast({ type: "sessions.changed" });
    return r.reply({});
  };
  const worker = async (msg: Msg<"worker.close" | "worker.remove">, r: Respond) => {
    if (typeof msg.sessionId !== "string") return r.fail("bad_request", "sessionId must be a string");
    const err = await orchestration.userOp(msg.type === "worker.close" ? "close" : "remove", msg.sessionId);
    return err ? r.fail(err.code, err.message) : r.reply({});
  };
  const workerKeepOpen = async (msg: Msg<"worker.keepOpen">, r: Respond) => {
    if (typeof msg.sessionId !== "string" || typeof msg.keepOpen !== "boolean") return r.fail("bad_request", "sessionId must be a string and keepOpen a boolean");
    if (!settings.get(msg.sessionId)?.coordinatorId) return r.fail("not_worker", "This session is not a worker");
    saveSettings(() => settings.set(msg.sessionId, { keepOpen: msg.keepOpen || undefined }, ["keepOpen"]));
    return r.reply({});
  };
  // Peer links (docs/spec.md "Peer links"): what a Hub asks of this daemon as its Side. A browser has no business here.
  let detachHub: (() => void) | undefined;
  const short = (x: unknown, max = 200) => typeof x === "string" && x.length > 0 && x.length <= max;
  const hubOnly = (r: Respond) => (conn.fromHub ? false : (r.fail("bad_request", "for the hub only"), true));
  const peerAttach = async (_msg: Msg<"peer.attach">, r: Respond) => {
    if (hubOnly(r)) return;
    detachHub ??= orchestration.peers.attachHub((m) => conn.send(m));
    return r.reply({});
  };
  const peerTree = async (msg: Msg<"peer.tree">, r: Respond) => {
    if (hubOnly(r)) return;
    if (!short(msg.sessionId)) return r.fail("bad_request", "sessionId must be a string");
    return r.reply(orchestration.peers.tree(msg.sessionId));
  };
  const peerDeliver = async (msg: Msg<"peer.deliver">, r: Respond) => {
    if (hubOnly(r)) return;
    const text = msg.text === undefined || short(msg.text, PEER_TEXT_MAX);
    const intro = msg.intro === undefined || short(msg.intro, 100_000);
    if (!short(msg.sessionId) || !short(msg.from) || !short(msg.name, 500) || typeof msg.wake !== "boolean" || !text || !intro) return r.fail("bad_request", "bad Peer message");
    const out = await orchestration.peers.fromHub(msg);
    return "code" in out ? r.fail(out.code, out.message) : r.reply(out);
  };
  const peerAnswer = async (msg: Msg<"peer.answer">, r: Respond) => {
    if (hubOnly(r)) return;
    if (!short(msg.id)) return r.fail("bad_request", "id must be a string");
    orchestration.peers.answered(msg);
    return r.reply({});
  };
  const rewind = async (msg: Msg<"session.rewindPreview" | "session.rewind">, r: Respond) => {
    const s = await find(r, msg.sessionId);
    if (!s) return;
    if (msg.type === "session.rewind" && !REWIND_MODES.includes(msg.mode)) return r.fail("bad_mode", `unknown rewind mode ${msg.mode}`);
    if (msg.type === "session.rewind") autoContinue.cancel(s.id);
    try {
      return r.reply(msg.type === "session.rewind" ? (await s.rewind(msg.userMessageId, msg.mode, msg.lastTurn), {}) : await s.previewRewind(msg.userMessageId));
    } catch (err) {
      return r.fail("rewind_failed", (err as Error).message);
    }
  };
  const search = async (msg: Msg<"sessions.search">, res: Respond) => {
    // One search per connection: a newer query (or an empty one, the palette closing) stops the running scan.
    searching?.abort();
    searching = undefined;
    if (typeof msg.query !== "string" || (msg.cwd !== undefined && typeof msg.cwd !== "string")) return res.fail("bad_query", "query must be a string");
    const query = msg.query.trim();
    if (query.length < MIN_SEARCH_CHARS) return res.reply({ scannedFiles: 0, scannedBytes: 0, ms: 0 });
    if (query.length > MAX_SEARCH_CHARS) return res.fail("bad_query", `query longer than ${MAX_SEARCH_CHARS} characters`);
    const cwd = msg.cwd === undefined ? undefined : allowed(msg.cwd);
    if (msg.cwd !== undefined && !cwd) return res.fail("cwd_not_allowed", `outside the allowlisted roots: ${msg.cwd}`);
    const ctl = (searching = new AbortController());
    // Only transcripts whose cwd is inside the roots (as session.list); newest first. Many transcripts share a cwd: allowed() once each.
    const ok = new Map<string, string | undefined>();
    const inside = (c: string) => (ok.has(c) ? ok.get(c) : (ok.set(c, allowed(c)), ok.get(c)));
    // An Aside's transcript copies its owner's: its hits would duplicate the owner's.
    const linked = new Map(settings.entries());
    const files = (await transcripts())
      .filter((t) => t.cwd && inside(t.cwd) && !deleting.has(t.sessionId) && !linked.get(t.sessionId)?.ownerId && (!cwd || trim(inside(t.cwd)!) === trim(cwd)))
      .sort((a, b) => b.lastModified - a.lastModified)
      .map((t) => ({ sessionId: t.sessionId, cwd: sessionCwd(t.cwd!), title: redact(t.summary), file: transcriptFile(projectsDir, transcriptCwd(t.sessionId, t.cwd!), t.sessionId) }));
    const done = await searchTranscripts(files, query, (r) => conn.send({ type: "sessions.search.result", reqId: msg.reqId, ...r }), { signal: ctl.signal });
    if (searching === ctl) searching = undefined;
    // No query text in the log (it may hold a secret).
    console.log(`sessions.search: ${done.scannedFiles} files, ${Math.round(done.scannedBytes / 1e6)} MB, ${done.ms} ms, first result ${done.firstMs ?? "-"} ms${done.stopped ? `, stopped: ${done.stopped}` : ""}`);
    return res.reply(done);
  };

  const handlers = {
    "session.create": create,
    "session.firstSend": firstSendOf,
    "session.defaultMode": defaultMode,
    "session.commands": commands,
    "session.agents": agents,
    "session.subscribe": subscribe,
    "session.page": pageOrEdits,
    "session.edits": pageOrEdits,
    "session.artifacts": pageOrEdits,
    "session.media": sessionMedia,
    "artifact.preview": artifactPreview,
    "preview.read": previewRead,
    "session.unsubscribe": unsubscribe,
    "session.prompt": prompt,
    "session.enqueue": enqueue,
    "session.dequeue": dequeue,
    "session.sendQueued": sendQueued,
    "session.bash": bash,
    "session.setModel": setModel,
    "session.setAgent": setAgent,
    "session.setPermissionMode": setModeOrEffort,
    "session.setEffort": setModeOrEffort,
    "fs.upload": upload,
    "session.handoff": handoff,
    "session.continued": continued,
    "uploads.export": exportUploads,
    "session.cancelContinue": cancelContinue,
    "session.clearInterrupted": clearInterrupted,
    "session.interrupt": interrupt,
    "session.stopSubagent": stopSubagent,
    "session.backgroundShell": backgroundShell,
    "session.allowDenied": allowDenied,
    "session.localSettingsFile": localSettingsFileOf,
    "session.alwaysAllowDenied": alwaysAllowDenied,
    "session.shellOutput": shellOutput,
    "session.stopShell": stopShell,
    "permission.respond": permissionRespond,
    "question.respond": questionRespond,
    "models.list": modelsList,
    "session.list": listSessions,
    "session.ids": idsOf,
    "session.read": readText,
    "project.open": projectOpen,
    "project.remove": projectRemove,
    "back.set": back,
    "back.done": back,
    "back.brief": back,
    "discussion.point": discussion,
    "discussion.done": discussion,
    "discussion.outcome": discussion,
    "discussion.skip": discussion,
    "discussion.deletePoint": discussion,
    "discussion.end": discussion,
    "discussion.cancelSend": discussion,
    "discussion.cancel": discussion,
    "discussion.update": discussion,
    "session.rename": renameOrArchive,
    "session.archive": renameOrArchive,
    "session.delete": del,
    "aside.open": asideOpen,
    "session.quickCompact": quickCompact,
    "session.fork": fork,
    "session.share": share,
    "aside.close": asideClose,
    "aside.keep": asideKeep,
    "worker.close": worker,
    "worker.remove": worker,
    "worker.keepOpen": workerKeepOpen,
    "peer.attach": peerAttach,
    "peer.tree": peerTree,
    "peer.deliver": peerDeliver,
    "peer.answer": peerAnswer,
    "session.rewindPreview": rewind,
    "session.rewind": rewind,
    "sessions.search": search,
    // The user's answer to an `access_request` card of an Assistant session (docs/spec.md "Assistant: access").
    "assistant.access": async (msg: Msg<"assistant.access">, r: Respond) => {
      if (typeof msg.sessionId !== "string" || typeof msg.requestId !== "string" || typeof msg.approve !== "boolean") return r.fail("bad_request", "sessionId and requestId must be strings and approve a boolean");
      if (msg.items !== undefined && !(Array.isArray(msg.items) && msg.items.length <= 50 && msg.items.every((x) => typeof x === "string"))) return r.fail("bad_request", "items must be an array of at most 50 strings");
      const err = await assistant.settleAccess(msg.sessionId, msg.requestId, msg.approve, msg.items);
      return err ? r.fail(err.code, err.message) : r.reply({});
    },
    // The user stops watches of an Assistant session (docs/spec.md "Assistant: watch").
    "assistant.unwatch": async (msg: Msg<"assistant.unwatch">, r: Respond) => {
      const ids = msg.sessionIds;
      if (typeof msg.sessionId !== "string" || (ids !== undefined && !(Array.isArray(ids) && ids.length <= 200 && ids.every((id) => typeof id === "string")))) return r.fail("bad_request", "sessionId must be a string and sessionIds an array of at most 200 strings");
      const res = assistant.unwatch(msg.sessionId, ids);
      return "code" in res ? r.fail(res.code, res.message) : r.reply(res);
    },
  } satisfies Handlers<SessionsTypes>;
  return {
    handlers,
    close() {
      unsubscribes.forEach((u) => u());
      searching?.abort();
      detachHub?.();
    },
  };
}
