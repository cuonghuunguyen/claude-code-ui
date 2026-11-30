// Quick compact in place on OpenCode 1 (docs/spec.md "Quick compact"): OpenCode has no API that writes a compaction summary, so the daemon inserts it into
// OpenCode's SQLite database (`opencode.db`, WAL) while the server runs. Probed on 1.19.5 (development-docs GH-1019 oc1-probe): a user message with a
// `compaction` part, then an assistant message with `summary: true`, `finish` and the digest as its text part, both sorted after every message of the
// session. OpenCode reads the history from the database on every prompt-loop step, so the next prompt sees only the digest and what follows it. The write
// sends no event: the session emits the part itself.
// Conservative by design: one tested version line, the exact columns, one short IMMEDIATE transaction that re-checks the session's last message, nothing
// written on any mismatch. A `Mismatch` before the digest makes the caller fall back to the new-session quick compact; one in the write itself fails the compact.
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

/** OpenCode versions whose database layout was checked live. Another version gets the new-session quick compact. */
export const OPENCODE_DB_VERSION = /^1\.19\.\d+$/;

/** The columns each table must have, exactly (an extra NOT NULL column would make an insert fail or leave a row OpenCode cannot read). */
const COLUMNS: Record<string, readonly string[]> = {
  message: ["id", "session_id", "time_created", "time_updated", "data"],
  part: ["id", "message_id", "session_id", "time_created", "time_updated", "data"],
};
/** Columns of `session` the guard reads. */
const SESSION_COLUMNS = ["id", "revert", "time_compacting"];

/** The in-place write cannot run on this database: the reason (the caller makes a new session instead). */
export class Mismatch extends Error {}
/** The session changed while the digest was built (a turn, a background subagent's report): nothing is written; the user may try again. */
export class Moved extends Error {}

type Row = { id: string; time: number; data: Record<string, unknown> };
export type CompactRows = { user: Row; assistant: Row; compaction: Row; text: Row };

/** Opens `file` read-write. Throws Mismatch when `node:sqlite` is missing (Node before 22.13) or the file does not exist. */
export async function openOpenCodeDb(file: string): Promise<DatabaseSync> {
  let sqlite: typeof import("node:sqlite");
  try {
    sqlite = await import("node:sqlite");
  } catch {
    throw new Mismatch("this Node.js has no node:sqlite (needs 22.13 or later)");
  }
  if (!existsSync(file)) throw new Mismatch(`no OpenCode database at ${file}`);
  const db = new sqlite.DatabaseSync(file);
  // The calls are synchronous: a lock OpenCode holds blocks the daemon for at most this long (OpenCode's own writes hold it for milliseconds).
  db.exec("PRAGMA busy_timeout = 1000");
  return db;
}

/** The database has the layout the rows are written for and session `sessionId`; else Mismatch. */
export function checkSchema(db: DatabaseSync, sessionId: string) {
  const columns = (table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  for (const [table, want] of Object.entries(COLUMNS)) {
    const have = columns(table);
    if (have.length !== want.length || want.some((c) => !have.includes(c))) throw new Mismatch(`OpenCode's ${table} table has the columns ${have.join(", ") || "none"}, not ${want.join(", ")}`);
  }
  const session = columns("session");
  const missing = SESSION_COLUMNS.filter((c) => !session.includes(c));
  if (missing.length) throw new Mismatch(`OpenCode's session table has no ${missing.join(", ")}`);
  if (!db.prepare("SELECT 1 FROM session WHERE id = ?").get(sessionId)) throw new Mismatch("the session is not in OpenCode's database");
}

const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/**
 * The two messages and two parts of an in-place compact (pure). `lastUser` and `lastAssistant` are the `data` of the session's newest messages of each role:
 * the new rows take their agent, model and path, as OpenCode's own compaction does. `ids` must sort after every message and part of the session.
 */
export function compactRows(o: { lastUser: Record<string, unknown>; lastAssistant: Record<string, unknown>; digest: string; tokens: number; now: number; ids: { user: string; assistant: string; compaction: string; text: string } }): CompactRows {
  const { lastUser: u, lastAssistant: a } = o;
  const model = u.model as { providerID?: unknown; modelID?: unknown } | undefined;
  const path = a.path as { cwd?: unknown; root?: unknown } | undefined;
  if (!str(u.agent) || !str(model?.providerID) || !str(model?.modelID)) throw new Mismatch("the last user message has no agent or model");
  if (!str(a.mode) || !str(a.agent) || !str(a.providerID) || !str(a.modelID) || !str(path?.cwd) || !str(path?.root)) throw new Mismatch("the last assistant message has no mode, agent, model or path");
  const t = o.now;
  const tokens = Math.max(0, Math.round(o.tokens));
  return {
    user: { id: o.ids.user, time: t, data: { role: "user", time: { created: t }, agent: u.agent, model: { providerID: model.providerID, modelID: model.modelID } } },
    // `finish` and a later `time.created` than the user message: OpenCode takes the compaction as done, not as a pending task (message-v2.ts `latest`).
    assistant: {
      id: o.ids.assistant,
      time: t + 1,
      data: { parentID: o.ids.user, role: "assistant", mode: a.mode, agent: a.agent, path: { cwd: path.cwd, root: path.root }, modelID: a.modelID, providerID: a.providerID, summary: true, cost: 0, tokens: { total: tokens, input: tokens, output: 0, reasoning: 0, cache: { write: 0, read: 0 } }, time: { created: t + 1, completed: t + 1 }, finish: "stop" },
    },
    compaction: { id: o.ids.compaction, time: t, data: { type: "compaction", auto: false } },
    text: { id: o.ids.text, time: t + 1, data: { type: "text", text: o.digest, time: { start: t + 1, end: t + 1 } } },
  };
}

/**
 * Writes the compact of session `sessionId` in one IMMEDIATE transaction, only when `after` is still the session's newest message, it is not an unfinished
 * assistant message, no undo (`revert`) or OpenCode compaction is pending, and the new ids sort after every message of the session. `rows` builds the rows
 * from the newest user and assistant `data` and the time to write at. Throws Moved or Mismatch; nothing is written then.
 */
export function writeCompact(db: DatabaseSync, sessionId: string, after: string, rows: (last: { user: Record<string, unknown>; assistant: Record<string, unknown>; now: number }) => CompactRows): CompactRows {
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = db.prepare("SELECT revert, time_compacting FROM session WHERE id = ?").get(sessionId) as { revert: string | null; time_compacting: number | null } | undefined;
    if (!session) throw new Mismatch("the session is not in OpenCode's database");
    if (session.revert) throw new Moved("An undo is pending in this session");
    if (session.time_compacting) throw new Moved("OpenCode is compacting this session");
    const newest = (role?: string) =>
      db.prepare(`SELECT id, time_created, data FROM message WHERE session_id = ?${role ? " AND json_extract(data, '$.role') = ?" : ""} ORDER BY time_created DESC, id DESC LIMIT 1`).get(...(role ? [sessionId, role] : [sessionId])) as { id: string; time_created: number; data: string } | undefined;
    const last = newest();
    if (last?.id !== after) throw new Moved("A message arrived while the digest was built");
    const lastData = JSON.parse(last.data) as { role?: string; time?: { completed?: number } };
    if (lastData.role === "assistant" && !lastData.time?.completed) throw new Moved("Turn running");
    const user = newest("user");
    const assistant = newest("assistant");
    if (!user || !assistant) throw new Mismatch("the session has no user and assistant message");
    const out = rows({ user: JSON.parse(user.data), assistant: JSON.parse(assistant.data), now: Math.max(Date.now(), last.time_created + 1) });
    const top = db.prepare("SELECT max(id) AS id FROM message WHERE session_id = ?").get(sessionId) as { id: string | null };
    const topPart = db.prepare("SELECT max(id) AS id FROM part WHERE session_id = ?").get(sessionId) as { id: string | null };
    if ((top.id && out.user.id <= top.id) || (topPart.id && out.compaction.id <= topPart.id)) throw new Mismatch("the new ids would not sort after the session's messages");
    const message = db.prepare("INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)");
    const part = db.prepare("INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?)");
    for (const m of [out.user, out.assistant]) message.run(m.id, sessionId, m.time, m.time, JSON.stringify(m.data));
    part.run(out.compaction.id, out.user.id, sessionId, out.compaction.time, out.compaction.time, JSON.stringify(out.compaction.data));
    part.run(out.text.id, out.assistant.id, sessionId, out.text.time, out.text.time, JSON.stringify(out.text.data));
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
