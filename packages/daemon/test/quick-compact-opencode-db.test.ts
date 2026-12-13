// @module-tag user-visible
// Contract: the in-place quick compact writes OpenCode 1's internal database (no API, no contract of OpenCode's): every guard writes nothing.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { checkSchema, compactRows, Mismatch, Moved, writeCompact } from "../src/quick-compact-opencode-db.ts";

const U = "msg_000000000001AAAAAAAAAAAAAA";
const A = "msg_000000000002AAAAAAAAAAAAAA";
const user = { role: "user", time: { created: 1 }, agent: "build", model: { providerID: "deepseek", modelID: "deepseek-flash" } };
const assistant = { role: "assistant", parentID: U, mode: "build", agent: "build", path: { cwd: "/p", root: "/p" }, providerID: "deepseek", modelID: "deepseek-flash", time: { created: 2, completed: 3 }, finish: "stop" };

/** OpenCode 1.19.5's tables (the columns the write uses) with one finished exchange. */
function db(o: { revert?: string; compacting?: number; assistant?: object } = {}) {
  const d = new DatabaseSync(":memory:");
  d.exec(`CREATE TABLE session (id text PRIMARY KEY, revert text, time_compacting integer);
    CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);
    CREATE TABLE part (id text PRIMARY KEY, message_id text NOT NULL, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);`);
  d.prepare("INSERT INTO session VALUES ('ses_a', ?, ?)").run(o.revert ?? null, o.compacting ?? null);
  const m = d.prepare("INSERT INTO message VALUES (?, 'ses_a', ?, ?, ?)");
  m.run(U, 1, 1, JSON.stringify(user));
  m.run(A, 2, 2, JSON.stringify(o.assistant ?? assistant));
  return d;
}
let n = 0;
const ids = (prefix = "msg_ffffffffffff") => ({ user: `${prefix}${++n}u`, assistant: `${prefix}${++n}v`, compaction: `prt_ffffffffffff${n}c`, text: `prt_ffffffffffff${n}t` });
const rows = (prefix?: string) => (last: { user: Record<string, unknown>; assistant: Record<string, unknown>; now: number }) => compactRows({ lastUser: last.user, lastAssistant: last.assistant, digest: "[claude-ui quick compact] source=ses_a\nd", tokens: 10, now: last.now, ids: ids(prefix) });
const count = (d: DatabaseSync) => [(d.prepare("SELECT count(*) AS n FROM message").get() as { n: number }).n, (d.prepare("SELECT count(*) AS n FROM part").get() as { n: number }).n];

describe("writeCompact", () => {
  it("writes the compaction user message and the summary message with their parts", () => {
    const d = db();
    const out = writeCompact(d, "ses_a", A, rows());
    expect(count(d)).toEqual([4, 2]);
    expect(out.assistant.data).toMatchObject({ parentID: out.user.id, summary: true, finish: "stop" });
  });

  it.each([
    ["a message newer than the digest", () => db(), U, Moved],
    ["an undo pending", () => db({ revert: JSON.stringify({ messageID: A }) }), A, Moved],
    ["OpenCode compacting", () => db({ compacting: 5 }), A, Moved],
    ["an unfinished assistant message", () => db({ assistant: { ...assistant, time: { created: 2 } } }), A, Moved],
  ] as const)("refuses with %s and writes nothing", (_, make, after, kind) => {
    const d = make();
    expect(() => writeCompact(d, "ses_a", after, rows())).toThrow(kind);
    expect(count(d)).toEqual([2, 0]);
  });

  it("refuses ids that would not sort after the session's, and a table layout it was not checked on", () => {
    const d = db();
    expect(() => writeCompact(d, "ses_a", A, rows("msg_000000000000"))).toThrow(Mismatch);
    expect(count(d)).toEqual([2, 0]);
    d.exec("ALTER TABLE message ADD COLUMN extra text");
    expect(() => checkSchema(d, "ses_a")).toThrow(Mismatch);
  });
});
