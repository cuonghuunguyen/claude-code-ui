// The Claude Engine catalogue (ADR 0001: the SDK transcript is the store): listing, restoring, locating, renaming, archiving, deleting and forking Claude sessions, moved out of server.ts.
import { SUBSCRIPTION_CACHE_MS } from "./cold-cache.ts";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { appendFile, open, stat } from "node:fs/promises";
import { join } from "node:path";
import { createAdapter, EFFORTS, permissionModesFor, type ModelInfo, type PermissionMode, type SessionListItem, type MemoryFile, type SlashCommand } from "@claude-ui/protocol";
import { deleteSession, forkSession, getSessionInfo, listSessions, renameSession, tagSession, type Query, type query as sdkQuery, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { asideForkPoint } from "./aside.ts";
import { CLAUDE_CAPABILITIES, claudeEngine } from "./claude-engine.ts";
import { readDefaultMode } from "./default-mode.ts";
import { projectOverrides } from "./project-overrides.ts";
import { isModel, type CatalogueContext, type CatalogueList, type EngineCatalogue, type ListCtx } from "./engine-catalogue.ts";
import { lastEntryTime, mapLimit } from "./session-scan.ts";
import { timed } from "./config.ts";
import { claudeMemoryOnDisk, once } from "./memory-files.ts";
import { queuedQuery, Session, transcriptModel, type SessionSettings, type Transcript } from "./session.ts";
import { interleaveRuns } from "./transcript.ts";
import { capOf, fitCap, writeDigestFiles } from "./quick-compact.ts";
import { claudeDigestEvents, claudeSummarise, inPlaceRows, nameRows } from "./quick-compact-claude.ts";

/** A Claude session id is a UUID: it becomes a transcript file name, so only this shape does. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** SDK title of a transcript whose only prompt is /clear (or its aliases /reset, /new). */
const CLEARED = /^\/(clear|reset|new)$/;
/** SDK session tag that marks an archived session (no archive flag of its own; ADR 0001: no store of ours). */
export const ARCHIVED_TAG = "archived";
/** session.list waits this long for the model list (auto mode of new sessions) before it replies without it. */
export const MODEL_LIST_WAIT_MS = 2000;
/** Bytes read from a transcript's end to find its last message; more than a few large tool results. */
const TAIL_BYTES = 256 * 1024;
/** Transcript path → last message time for the file version (mtime, size) it was read from. */
/** `listed`: the transcript scan's mtime and size when the file was read (lastMessageAt skips the open while they hold). */
const lastMessageCache = new Map<string, { version: string; listed?: string; at: number | undefined }>();

/**
 * The SDK's project folder name of `cwd`: every non-alphanumeric character is `-`; a name over 200 characters is cut to 200 and
 * gets `-<abs(31-hash of cwd) in base 36>` (the SDK's own rule; the CLI stores the transcript there).
 */
export function projectFolder(cwd: string): string {
  const name = cwd.replace(/[^a-zA-Z0-9]/g, "-");
  if (name.length <= 200) return name;
  let h = 0;
  for (let i = 0; i < cwd.length; i++) h = ((h << 5) - h + cwd.charCodeAt(i)) | 0;
  return `${name.slice(0, 200)}-${Math.abs(h).toString(36)}`;
}
export const transcriptFile = (projectsDir: string, cwd: string, sessionId: string) => join(projectsDir, projectFolder(cwd), `${sessionId}.jsonl`);

/** The uuid of the last chain row (user, assistant, attachment or system with a `uuid`) in a transcript's tail; undefined for none. */
export async function lastChainUuid(file: string): Promise<string | undefined> {
  let fh;
  try {
    fh = await open(file, "r");
  } catch {
    return undefined;
  }
  try {
    const size = (await fh.stat()).size;
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const r = JSON.parse(lines[i]!) as { type?: string; uuid?: string; isSidechain?: boolean };
        if (r.uuid && !r.isSidechain && ["user", "assistant", "attachment", "system"].includes(r.type ?? "")) return r.uuid;
      } catch {
        // A partial first line of the tail, or a line that is no JSON.
      }
    }
    return undefined;
  } finally {
    await fh.close();
  }
}

/**
 * Permission mode of the last prompt and effort of the last reply in a session's raw transcript (getSessionMessages() drops
 * both fields): the restore fallback when sessions.json has no entry. Absent fields stay undefined. Reads the raw lines readTranscript
 * parsed (GH-274: no second read of the file).
 */
function transcriptSettings(entries: readonly unknown[]): { permissionMode?: unknown; effort?: unknown } {
  const found: { permissionMode?: unknown; effort?: unknown } = {};
  for (let i = entries.length - 1; i >= 0 && (found.permissionMode === undefined || found.effort === undefined); i--) {
    const e = entries[i] as { type?: string; isSidechain?: boolean; permissionMode?: unknown; effort?: unknown } | null;
    if (!e || typeof e !== "object" || e.isSidechain) continue;
    if (e.type === "user" && found.permissionMode === undefined && "permissionMode" in e) found.permissionMode = e.permissionMode;
    if (e.type === "assistant" && found.effort === undefined && "effort" in e) found.effort = e.effort;
  }
  return found;
}

/**
 * Time of the last user or assistant entry in a session's transcript, read from its end. Not the file mtime: on exit
 * the CLI appends metadata (`last-prompt`, `cost-state`), so every live session looks just used after a daemon restart.
 * Undefined when the file or such an entry is not found (e.g. the entry is further back than `TAIL_BYTES`).
 */
async function lastMessageAt(projectsDir: string, cwd: string, sessionId: string, scanned?: { lastModified: number; fileSize?: number }) {
  const file = transcriptFile(projectsDir, cwd, sessionId);
  const listed = scanned?.fileSize !== undefined ? `${scanned.lastModified}:${scanned.fileSize}` : undefined;
  const hit = listed && lastMessageCache.get(file);
  if (hit && hit.listed === listed) return hit.at;
  const read = await lastEntryTime(file, TAIL_BYTES);
  if (!read) return undefined;
  lastMessageCache.set(file, { version: read.version, listed, at: read.at });
  return read.at;
}

export type History = {
  listSessions: typeof listSessions;
  getSessionInfo: typeof getSessionInfo;
  getSessionMessages: typeof import("@anthropic-ai/claude-agent-sdk").getSessionMessages;
  /** Subagent run transcripts (`<session>/subagents/agent-<id>.jsonl`); not in getSessionMessages(). */
  listSubagents?: typeof import("@anthropic-ai/claude-agent-sdk").listSubagents;
  getSubagentMessages?: typeof import("@anthropic-ai/claude-agent-sdk").getSubagentMessages;
  renameSession?: typeof renameSession;
  tagSession?: typeof tagSession;
  deleteSession?: typeof deleteSession;
  /** Aside (docs/spec.md "Aside"): copies the owner transcript up to a message into a new session. */
  forkSession?: typeof forkSession;
};
type Scanned = Awaited<ReturnType<typeof listSessions>>;

/** What the Claude catalogue needs beyond CatalogueContext: the transcript machinery that session.search and the live mirror share. */
export type ClaudeDeps = {
  history: Required<Pick<History, "getSessionInfo" | "renameSession" | "tagSession" | "deleteSession" | "forkSession">>;
  claudeDir: string;
  projectsDir: string;
  /** The cached transcript scan. */
  transcripts(): Promise<Scanned>;
  readTranscript(id: string, listedCwd: string): Promise<Transcript>;
  /** Transcript folders by session id, and the transcript stamps of the live mirror (set when a restore starts). */
  transcriptCwds: Map<string, string>;
  stamps: Map<string, string>;
  statStamp(file: string): string;
  transcriptCwd(id: string, cwd: string): string;
  sessionCwd(cwd: string): string;
  /** The model list of the Claude account of `cwd`'s Project (the global account without a folder). */
  modelList(cwd?: string): Promise<ModelInfo[]>;
  /** Quick compact: the session's uploads folder (the CLI reads it without a prompt; the digest's files go in it) and the env of the Project's Claude account for the summary turn. */
  uploadDir?(id: string): string | undefined;
  claudeEnvFor?(cwd: string): NodeJS.ProcessEnv;
  /** The SDK's query() (tests inject a fake). */
  query?: typeof sdkQuery;
  supportsAuto(model: string, cwd?: string): boolean;
  localFiles(cwd: string): Promise<string[]>;
  commandsOf(cwd: string): Promise<SlashCommand[]>;
  /** The draft token of a new-session tab's uploads: the session gets their id (one claim per token). */
  claimUpload(draft: string): string | undefined;
  /** Sessions whose delete is in progress. */
  deleting: Pick<ReadonlySet<string>, "has">;
  /** Unloads a session whose transcript was deleted outside the daemon; false when it started again or is being deleted. */
  dropGone(id: string): Promise<boolean>;
  modelListWaitMs?: number;
  /** Another Engine's id shape (Codex: a version 7 UUID): such an id is a Claude one only when a transcript has it. Absent: every UUID is. */
  foreignId?: (id: string) => boolean;
  /** Resolves once the CLI holder's boot list is read: a restore before it could start a second CLI next to the held one. */
  holderReady?: Promise<void>;
};

export function createClaudeCatalogue(ctx: CatalogueContext, d: ClaudeDeps): EngineCatalogue {
  const { history } = d;
  /** Claude sessions whose transcript this run has seen (listed or restored): one that is gone later was deleted outside the daemon. */
  const hadTranscript = new Set<string>();
  /** First prompt of a session cleared into, by ID; found once, it stays. */
  const clearedTitles = new Map<string, string>();
  /**
   * The SDK titles a session cleared into (/clear) "/clear" until it finds a prompt in the transcript's head read window, which
   * a background task's notification turn can fill: its first prompt from the transcript, none yet "New session".
   */
  /** Cleared sessions read without a prompt, by ID: the scan's mtime and size then; not read again while they hold. */
  const untitledAt = new Map<string, string>();
  async function clearedTitle(id: string, cwd: string, scanned?: { lastModified: number; fileSize?: number }) {
    if (clearedTitles.has(id)) return clearedTitles.get(id)!;
    // A /clear that was never prompted stays "New session": without this, every list read each such transcript again.
    const stamp = scanned?.fileSize !== undefined ? `${scanned.lastModified}:${scanned.fileSize}` : undefined;
    if (stamp && untitledAt.get(id) === stamp) return "New session";
    const main = await d.readTranscript(id, cwd).then((t) => t.main, () => []);
    const adapter = createAdapter();
    const prompt = main.flatMap((m) => adapter.convert(m as SDKMessage)).find((p) => p.type === "user_text");
    if (!prompt) {
      if (stamp) untitledAt.set(id, stamp);
      return "New session";
    }
    untitledAt.delete(id);
    clearedTitles.set(id, prompt.text);
    return prompt.text;
  }

  /**
   * The Project's `mode` override, else `permissions.defaultMode` of the Claude settings for `cwd`, else Settings `sessions.defaultMode`,
   * when this daemon offers it for `model` (bypass needs the daemon flag, auto a model with support): an override never widens that list.
   */
  const defaultModeFor = async (cwd: string, model = "default") => {
    const settings = ctx.appSettings.get();
    const mode = projectOverrides(settings, cwd).mode ?? readDefaultMode(d.claudeDir, cwd, await d.localFiles(cwd)) ?? settings.sessions.defaultMode;
    return permissionModesFor({ allowBypass: ctx.allowBypass, supportsAuto: d.supportsAuto(model, cwd) }).find((m) => m === mode);
  };

  /** The Claude sessions with an id of another Engine's shape: read from the transcript file names when such an id first comes, so a restore before the first list finds them. */
  const known7 = new Set<string>();
  let read7 = false;
  const note = (id: string) => void (d.foreignId?.(id) && known7.add(id));
  function foreign(id: string): boolean {
    if (!d.foreignId?.(id) || known7.has(id)) return false;
    if (read7) return true;
    read7 = true;
    const names = (dir: string) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    };
    for (const folder of names(d.projectsDir)) for (const file of names(join(d.projectsDir, folder))) if (file.endsWith(".jsonl")) note(file.slice(0, -".jsonl".length));
    return !known7.has(id);
  }

  async function list(lctx: ListCtx): Promise<CatalogueList> {
    // The model list starts a CLI: not waiting longer than this offers no auto mode until it is there.
    await new Promise<void>((done) => {
      const t = setTimeout(done, d.modelListWaitMs ?? MODEL_LIST_WAIT_MS);
      d.modelList().catch(() => {}).then(() => (clearTimeout(t), done()));
    });
    const items = new Map<string, SessionListItem>();
    const all = await d.transcripts();
    for (const t of all) note(t.sessionId);
    // One read of sessions.json per list (read after the scan: an Aside's link is written right after its fork, so a scan that sees the fork finds the link).
    const { linked, links } = lctx.read();
    const known = new Set(all.map((t) => t.sessionId));
    // One realpath per distinct cwd per list, not two per transcript: each is a blocking call (slow on Windows), and hundreds of
    // transcripts share a few dozen cwds.
    const canonical = new Map<string, string | undefined>();
    const allowedCwd = (cwd: string) => (canonical.has(cwd) ? canonical.get(cwd) : (canonical.set(cwd, ctx.allowed(cwd)), canonical.get(cwd)));
    const lastAt = new Map(await mapLimit(all, 8, async (t) => [t.sessionId, t.cwd && allowedCwd(t.cwd) ? await lastMessageAt(d.projectsDir, t.cwd, t.sessionId, t) : undefined] as const));
    for (const t of all) {
      // An Aside is not a session of the list until Keep as session.
      if (!t.cwd || !allowedCwd(t.cwd) || linked.get(t.sessionId)?.ownerId) continue;
      const loaded = ctx.session(t.sessionId);
      const live = loaded?.info() ?? { state: "closed" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: [], capabilities: CLAUDE_CAPABILITIES, engine: claudeEngine.name };
      const title = CLEARED.test(t.summary) ? (loaded?.untitled() ? "New session" : await clearedTitle(t.sessionId, t.cwd, t)) : t.summary;
      if (loaded) hadTranscript.add(t.sessionId);
      items.set(t.sessionId, { ...live, id: t.sessionId, cwd: (process.platform === "win32" && allowedCwd(t.cwd)) || t.cwd, title, lastActivity: lastAt.get(t.sessionId) ?? t.lastModified, archived: t.tag === ARCHIVED_TAG, transcript: true, ...(!loaded?.live() && { live: false as const }), ...links(t.sessionId) });
    }
    // A loaded session whose transcript existed and is gone, with no CLI process: deleted outside the daemon (docs/spec.md "Sessions").
    for (const s of [...ctx.liveSessions()])
      if (hadTranscript.has(s.id) && !known.has(s.id) && !s.live() && !linked.get(s.id)?.ownerId && !d.deleting.has(s.id) && !(await history.getSessionInfo(s.id).catch(() => undefined))) await d.dropGone(s.id);
    return { items: [...items.values()], keep: (id) => known.has(id) };
  }

  /** A session's title as list() gives it: the SDK summary, a cleared session's first prompt. */
  async function title(s: Session) {
    const info = await history.getSessionInfo(s.id).catch(() => undefined);
    if (!info) return "New session";
    return CLEARED.test(info.summary) ? clearedTitle(s.id, info.cwd ?? s.cwd) : info.summary;
  }

  async function memoryFiles(cwd: string, s?: Session): Promise<MemoryFile[]> {
    const read = async (q: Query) => (await q.getContextUsage({ detail: "summary" })).memoryFiles ?? [];
    const live = s?.claudeQuery();
    const listed = await (live ? timed(read(live)) : queuedQuery(read, d.query, { cwd, persistSession: false, env: d.claudeEnvFor?.(cwd) })).catch((err: Error) => (console.error(`memory files of ${cwd} failed:`, err.message), []));
    const scopes: Record<string, MemoryFile["scope"]> = { Project: "project", Local: "local", AutoMem: "auto" };
    return once([...listed.map((f) => ({ path: f.path, scope: scopes[f.type] ?? "user", tokens: f.tokens })), ...claudeMemoryOnDisk(d.claudeDir, cwd)]);
  }

  return {
    engine: claudeEngine,
    memoryFiles,
    listScope: "roots",
    ownsId: (id) => UUID.test(id) && !foreign(id),
    isLocal: async (id) => UUID.test(id) && !!ctx.allowed((await history.getSessionInfo(id).catch(() => undefined))?.cwd),
    knownIds: async () => {
      const ok = new Map<string, boolean>();
      const inRootsCwd = (cwd: string) => (ok.has(cwd) ? ok.get(cwd)! : (ok.set(cwd, !!ctx.allowed(cwd)), ok.get(cwd)!));
      return (await d.transcripts()).filter((t) => t.cwd && inRootsCwd(t.cwd)).map((t) => t.sessionId);
    },
    entry: () => ({ engine: claudeEngine.name, capabilities: CLAUDE_CAPABILITIES, permissionModes: permissionModesFor({ allowBypass: ctx.allowBypass, supportsAuto: d.supportsAuto("default") }) }),
    startMode: async (cwd, model) => {
      await d.modelList(cwd).catch(() => {});
      return defaultModeFor(cwd, model) as Promise<PermissionMode | undefined>;
    },
    create: async (cwd, initial, o) => {
      // No await before this check and the new Session: a removal may have started during the caller's awaits (no live session in a deleted directory).
      if (ctx.isRemoving(cwd) || !existsSync(cwd)) return undefined;
      // The draft token of the new-session tab's uploads: the session gets their id, and with it their folder (one claim per token).
      const claimed = typeof o?.draft === "string" ? d.claimUpload(o.draft) : undefined;
      if (o?.draft !== undefined && !claimed) console.log("session.create: draft uploads not claimed");
      const s = ctx.track(new Session(cwd, ctx.sessionOpts(initial), claimed ? { id: claimed } : undefined));
      note(s.id);
      ctx.addProject(cwd);
      return s;
    },
    list,
    restore: (id, background) =>
      ctx.restoreSlot(id, background, async () => {
        await d.holderReady;
        const info = await history.getSessionInfo(id);
        if (!info?.cwd || !ctx.allowed(info.cwd)) return undefined;
        d.transcriptCwds.set(id, info.cwd);
        hadTranscript.add(id);
        note(id);
        // Before the read: a write during it changes the stamp, so the first subscriber syncs it.
        d.stamps.set(id, d.statStamp(transcriptFile(d.projectsDir, info.cwd, id)));
        const { main: messages, runs, entries } = await d.readTranscript(id, info.cwd);
        await d.modelList(info.cwd).catch(() => {});
        // Its worktree is being removed: no live session in a directory about to go.
        if (ctx.isRemoving(info.cwd)) return undefined;
        // The model row whose resolved ID the transcript last used ("default" first); the ID itself when none matches.
        const used = transcriptModel(messages);
        // No entry (sessions.json lost, a session of the terminal CLI): mode and effort the transcript last recorded.
        const saved = ctx.settings.get(id) ?? { model: undefined, ...transcriptSettings(entries ?? []) };
        const model = isModel(saved?.model) ? saved.model : used && ((await d.modelList(info.cwd).catch(() => [])).find((m) => m.resolvedModel === used)?.value ?? used);
        // A mode the daemon does not enable now (bypass without CLAUDE_UI_ALLOW_BYPASS) falls back to the default.
        const modes = permissionModesFor({ allowBypass: ctx.allowBypass, supportsAuto: d.supportsAuto(model ?? "default", info.cwd) });
        const permissionMode = modes.includes(saved.permissionMode as never) ? (saved.permissionMode as SessionSettings["permissionMode"]) : undefined;
        const effort = EFFORTS.includes(saved.effort as never) ? (saved.effort as SessionSettings["effort"]) : undefined;
        // Each run's messages name the Agent call that started it (parent_tool_use_id): they go right after that call's result, inside its turn.
        // A run whose call was compacted away renders nowhere: only its edits are kept (for the changes tab). Every message read stays known,
        // so the first sync does not log the pruned ones after all.
        const read = [...messages, ...runs.flat()].map((m) => m.uuid);
        // The cache has been cold since the transcript was last written.
        const stamp = await stat(transcriptFile(d.projectsDir, info.cwd, id)).then((st) => st.mtimeMs, () => undefined);
        return ctx.track(Session.restore(id, d.sessionCwd(info.cwd), interleaveRuns(messages, runs, { pruneOrphans: true }), { ...ctx.sessionOpts({ model, permissionMode, effort }), ...(stamp && { idleSince: stamp }) }, read));
      }),
    locate: async (id, live) => {
      const info = await history.getSessionInfo(id).catch(() => undefined);
      const cwd = live?.cwd ?? (info?.cwd && ctx.allowed(info.cwd));
      return cwd ? { cwd, transcript: !!info } : undefined;
    },
    stored: async (id) => {
      const i = await history.getSessionInfo(id);
      return i?.cwd ? { cwd: i.cwd, archived: i.tag === ARCHIVED_TAG } : undefined;
    },
    title,
    rename: async (id, cwd, name) => void (await history.renameSession(id, name, { dir: cwd })),
    archive: async (id, cwd, archived) => void (await history.tagSession(id, archived ? ARCHIVED_TAG : null, { dir: cwd })),
    delete: async (id, at) => {
      if (at.transcript) await history.deleteSession(id, { dir: at.cwd });
    },
    forkForAside: async (owner, name) => {
      let main: Awaited<ReturnType<typeof d.readTranscript>>["main"] = [];
      try {
        if (!owner.untitled()) main = (await d.readTranscript(owner.id, owner.cwd)).main;
      } catch (e) {
        throw new Error(`Could not read the session: ${(e as Error).message}`);
      }
      const at = asideForkPoint(main);
      if (!at) return { unavailable: "An aside needs a reply in this session first" };
      const dir = d.transcriptCwd(owner.id, owner.cwd);
      // The owner's transcript is only read: a running owner turn and an external turn are not touched.
      return { id: (await history.forkSession(owner.id, { dir, upToMessageId: at, title: name })).sessionId };
    },
    fork: async (owner, opts) => {
      if (opts?.before) return { unavailable: "Fork at a message is not supported for Claude sessions" };
      const title = opts?.title;
      if (owner.untitled()) return { unavailable: "The session has no messages to fork yet" };
      return { id: (await history.forkSession(owner.id, { dir: d.transcriptCwd(owner.id, owner.cwd), ...(title && { title }) })).sessionId };
    },
    quickCompact: async (source) => {
      // In place (`quickCompactInPlace`): the session keeps its ID, so its workers and background tasks keep reporting to it.
      const busy = (reason: string) => Object.assign(new Error(reason), { code: "quick_compact_busy" });
      const block = source.compactBlock();
      if (block) throw busy(block);
      let result: { tokens: number; summarised: boolean } | undefined;
      const upload = d.uploadDir?.(source.id);
      if (!upload) throw new Error("no uploads folder for the session");
      // A folder per compact: an earlier digest, folded into this one, still names its own files.
      const boundary = randomUUID();
      const outDir = join(upload, "quick-compact", boundary);
      const dir = d.transcriptCwd(source.id, source.cwd);
      const file = transcriptFile(d.projectsDir, dir, source.id);
      try {
        // The digest is built under the session's queue lock: a prompt sent meanwhile waits and is not in the digest.
        const done = await source.compactInPlace(async () => {
          let main: Awaited<ReturnType<typeof d.readTranscript>>["main"] = [];
          try {
            if (!source.untitled()) main = (await d.readTranscript(source.id, source.cwd)).main;
          } catch (e) {
            throw new Error(`Could not read the session: ${(e as Error).message}`);
          }
          const { earlier, events } = claudeDigestEvents(main);
          if (!events.length) return undefined;
          const model = source.info().model;
          const usage = source.contextUsage();
          const window = usage?.maxTokens ?? (/\[1m\]/i.test(model) ? 1_000_000 : 200_000);
          const sourceTitle = await title(source);
          const digest = await fitCap({ sessionId: source.id, title: sourceTitle, transcript: file, outDir, ...(earlier && { earlier }), events }, capOf(window), claudeSummarise({ cwd: source.cwd, env: d.claudeEnvFor?.(source.cwd) }));
          writeDigestFiles(outDir, digest.files);
          result = { tokens: digest.tokens, summarised: digest.summarised };
          return {
            digest: digest.text,
            append: async () => {
              const rows = inPlaceRows({ id: source.id, cwd: dir, lastUuid: await lastChainUuid(file), digest: digest.text, preTokens: usage?.totalTokens ?? Math.round(digest.tokens), now: new Date(), boundary, names: await nameRows(file) });
              await appendFile(file, rows.text);
              return rows;
            },
          };
        });
        if (!done || !result) return { unavailable: "Quick compact needs a reply in this session first" };
        return { id: source.id, ...result };
      } catch (e) {
        rmSync(outDir, { recursive: true, force: true });
        throw e;
      }
    },
    // The daemon strips API keys (claude-env.ts withoutApiKeys): every Claude account here is a subscription (ADR 0002).
    coldCache: async (source) => ({ lifetimeMs: SUBSCRIPTION_CACHE_MS, window: source.contextUsage()?.maxTokens ?? (/\[1m\]/i.test(source.info().model) ? 1_000_000 : 200_000) }),
    commands: (cwd) => d.commandsOf(cwd),
    agents: async () => ({ agents: [] }),
    models: (cwd) => d.modelList(cwd),
    forget: (id) => void hadTranscript.delete(id),
    close: async () => {},
  };
}
