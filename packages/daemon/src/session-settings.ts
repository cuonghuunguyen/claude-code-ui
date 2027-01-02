// sessions.json: each session's model, permission mode and effort for a restore after a restart (docs/spec.md "Sessions").
import { createJsonFile } from "./json-file.ts";
import type { ContinuedLink, Part } from "@claude-ui/protocol";
import type { ChildRecord } from "./codex-engine.ts";
import type { BackgroundEnds, ForkLinks } from "./codex-run.ts";
import type { SessionSettings } from "./session.ts";
import type { QuestionClaim } from "./coordinator-question.ts";

/** sessions.json keeps the settings of this many sessions (most recently changed). */
export const MAX_SETTINGS = 1000;

/**
 * `prune` keeps a transcript-less entry saved this recently: it may belong to a new session live on another daemon of the
 * user (other port), whose transcript appears only with its first prompt.
 */
export const PRUNE_GRACE_MS = 24 * 60 * 60 * 1000;

/** A worker a Peer link names (peer-links.ts). `path`: its worker names below the link's coordinator; `told`: it got the line about its Peers. */
export type PeerMember = { id: string; path: string; task: string; when: string; told?: true };
/** `wakes`: Wakes used since it was made or renewed. */
export type PeerLink = { id: string; topic: string; members: PeerMember[]; wakes: number; at: number };
/**
 * Orchestration links (orchestration.ts): a worker has its coordinator's ID, its name, its cwd and the port of the daemon that
 * started it. A coordinator is any session that has a worker. (Files from before may still hold `role: "coordinator"`: ignored.)
 */
export type Link = { coordinatorId?: string; name?: string; cwd?: string; port?: number; /** The agent the session runs as: worker_start `agent` (Claude: qualified agent type name), or (OpenCode) the agent the user chose. */ agent?: string;
  /** The run of a Scheduled task that started this session. */
  scheduled?: { taskId: string; runId: string };
  /** Descends from a session of a Scheduled run (schedule-lineage.ts): it changes no Scheduled task. */
  fromScheduled?: true;
  /** Aside (docs/spec.md "Aside"): the owner session while not kept. */
  ownerId?: string;
  /** Aside: until the user changes its permission mode (stays after Keep as session). */
  readOnly?: true;
  /** GH-1117 Discussion mode: this Aside is that Point of a Discussion (settings `discussion.byOwner`, found by the Point's `sessionId`); exempt from the Aside cleanup while its record exists. */
  pointOf?: string;
  /** OpenCode fork run (docs/spec.md "Fork runs"): the OpenCode session that is the fork of `callId` of session `sessionId`; `prefix` = the messages copied from the parent (not part of the run). The list hides it; it is deleted with its parent. */
  forkOf?: { sessionId: string; callId: string; prefix: number };
  /** OpenCode inline task (docs/spec.md "Inline tasks"): the OpenCode session that is the inline run of `callId` of session `sessionId`. The list hides it; it is deleted with its parent; its steps show under the call after a reload. */
  inlineOf?: { sessionId: string; callId: string; /** Call ids of the inline session the user denied (OpenCode stores them as aborted). */ denied?: string[] };
  /** The upload folder of a session whose Engine chooses the id (OpenCode, Codex): the one of the files attached before it was created. Absent: the folder named like the session. */
  uploads?: string;
  /** Codex: the subagent threads this session started (codex-engine.ts). One that is missing here is of another Codex. */
  codexSubagents?: Record<string, ChildRecord>;
  /** Codex: the threads of this session's Fork runs (codex-run.ts), deleted with it. A thread attached to it that is missing here is of another Codex. */
  codexForks?: ForkLinks;
  /** Codex: the ends of background inline tasks that do not stand in the conversation (codex-run.ts). */
  codexInline?: BackgroundEnds;
  /** Quick compact into a new session while a background task runs: archive this source session when its last background task ends (compact-archive.ts). Cleared by an archive op or a user prompt. */
  archiveWhenIdle?: true;
  /** GH-574: worker_start / worker_keep_open keepOpen: no auto-close after a turn. */
  keepOpen?: true;
  /** On a coordinator: the Peer links it made between its workers (docs/spec.md "Peer links"). */
  peerLinks?: PeerLink[];
  /** On a worker: the user or its coordinator stopped it; no Peer message wakes it until a normal turn end or a prompt that is not daemon text. */
  stopped?: true;
  /** GH-851: a coordinator's open detached questions (question parts): restored as open cards after a daemon restart, dropped once the answer is delivered. */
  questions?: StoredQuestion[];
  /** Assistant (docs/spec.md "Assistant"): this session is an Assistant session (its cwd is the assistant folder). */
  assistant?: true;
  /** Assistant: the Assistant session that started or sent to this session; its prompts carry ASSISTANT_ORIGIN. */
  assistantId?: string;
  /** Assistant: the Assistant session that watches this session (one at a time; a new watch replaces it). */
  watchedBy?: string;
  /** GH-1287: the daemon `pid` that runs a turn of this session (busy since `at`); removed when it settles. A dead claim at the next start = the turn ended with its daemon. */
  busy?: QuestionClaim;
  /** GH-1287: the session's turn ended with its daemon (quit, restart by a script): when the next daemon found it (ms). Cleared by the next turn or session.clearInterrupted. */
  interrupted?: number;
  /** GH-575, on a Side: a worker a Hub's coordinator started here (`coordinatorId` is the Hub's session ID, unknown on this daemon). Nothing here delivers events for it; this daemon only runs its CLI lifecycle. */
  remote?: true;
  /** GH-575, on a Hub: the Side (SideInfo.id) that runs this worker. The session ID is in no local catalogue, so `prune` keeps it. */
  side?: string;
  /** GH-575, on a Side: the worker's depth in the Hub's tree, where the walk along `coordinatorId` ends (the Hub coordinator has no link here). */
  depth?: number;
  /** GH-725 Continue on Side: the sessions this one was continued in on another Side, per handoff id. */
  continuedTo?: Record<string, ContinuedLink>;
};
/** `claimedBy` (GH-1077): the daemon delivering the answer; another daemon neither answers nor restores the question while that claim holds (`claimLive`). */
export type StoredQuestion = Extract<Part, { type: "question" }> & { claimedBy?: QuestionClaim };
/** `saved`: when the entry last changed (ms); absent in files written before GH-91. */
type Entry = Partial<SessionSettings> & Link & { saved?: number };
const SETTINGS: (keyof SessionSettings)[] = ["model", "permissionMode", "effort"];
type Stored = Record<string, Entry>;

/** Without `file` the settings live in memory only (tests). Changes throw when the save fails; reads never throw. */
export function createSessionSettings({ file, max = MAX_SETTINGS, now = Date.now }: { file?: string; max?: number; now?: () => number } = {}) {
  // Insertion order = last change order: the oldest entries go first past `max`.
  const store = createJsonFile<Stored>(file, (raw) => (raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Stored) : {}), "session settings");
  const remove = (ids: string[]) => store.change((d) => ids.forEach((id) => delete d[id]));
  /**
   * An entry that holds what nothing else knows; it goes with its session. Open detached questions (GH-1077: the answer must still be claimable and restorable); Codex: the proof that a
   * subagent or a Fork run was made here, which a delete and a stricter mode need; an Aside that is not kept (its owner deletes it) or is read-only.
   */
  const needed = (e: Entry) => !!e.questions?.length || [e.codexForks, e.codexSubagents].some((r) => Object.keys(r ?? {}).length > 0) || !!e.ownerId || !!e.readOnly || !!e.peerLinks?.length;
  /** Puts `entry` last (most recently changed) and drops the oldest entries past `max`; those that are `needed` stay and do not count. */
  const touch = (d: Stored, id: string, entry: Entry) => {
    delete d[id];
    d[id] = entry;
    const ids = Object.keys(d).filter((k) => !needed(d[k]!));
    for (const old of ids.slice(0, Math.max(0, ids.length - max))) delete d[old];
  };
  return {
    get: (id: string): Entry | undefined => store.get()[id],
    ids: () => Object.keys(store.get()),
    entries: () => Object.entries(store.get()),
    /**
     * Sets only `fields` of `s` (default: all it has): another daemon's change to the other fields of the session stays.
     * Without settings in the latest file's entry (new session, only a link, or another daemon deleted it) all of `s` is saved.
     */
    set<S extends Partial<SessionSettings & Link>>(id: string, s: S, fields = Object.keys(s) as (keyof S)[]) {
      store.change((d) => {
        const old = d[id];
        const some = old && SETTINGS.some((k) => old[k] !== undefined);
        touch(d, id, { ...old, ...(some ? Object.fromEntries(fields.map((k) => [k, s[k]])) : s), saved: now() });
      });
    },
    /** Changes the stored detached questions of `id` on the latest file (`fn` gets them, returns the new list): another daemon's change in between is kept. */
    questions(id: string, fn: (stored: StoredQuestion[]) => StoredQuestion[]) {
      store.change((d) => {
        const old = d[id];
        const next = fn(old?.questions ?? []);
        if (!old?.questions?.length && !next.length) return;
        touch(d, id, { ...old, questions: next.length ? next : undefined, saved: now() });
      });
    },
    /** As questions(), for the Peer links of coordinator `id`. */
    peerLinks(id: string, fn: (stored: PeerLink[]) => PeerLink[]) {
      store.change((d) => {
        const old = d[id];
        const next = fn(old?.peerLinks ?? []);
        if (!old?.peerLinks?.length && !next.length) return;
        touch(d, id, { ...old, peerLinks: next.length ? next : undefined, saved: now() });
      });
    },
    delete: remove,
    /** Removes the entries `keep` rejects (no transcript, not live here) that were saved before the grace period; never a Hub link to a worker on a Side (`side`). */
    prune(keep: (id: string) => boolean) {
      const old = now() - PRUNE_GRACE_MS;
      const stale = Object.entries(store.get()).filter(([id, e]) => !keep(id) && !e.side && !((e.saved ?? 0) > old)).map(([id]) => id);
      if (stale.length) remove(stale);
    },
  };
}

export type SessionSettingsStore = ReturnType<typeof createSessionSettings>;
