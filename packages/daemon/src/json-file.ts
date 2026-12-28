// A small JSON file in the config dir that daemons of one user (other ports) share: projects.json, sessions.json.
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";

/**
 * Re-reads the file before every read and change when it changed (inode, size, mtime: a save renames a new file in), so each change applies to the latest content and never overwrites
 * another daemon's change. `parse` turns the parsed JSON (undefined: missing file; `corrupt`: the file could not be parsed and there is no data in memory yet) into the data; a hand-edited
 * file of another shape should come out empty. Without `file` the data lives in memory only (tests).
 * ponytail: no lock; two daemons writing in the same millisecond can still lose one change. Add a lock file if that shows up.
 * `strict` (the Scheduled tasks files, written under file-lock.ts): a change reads the file again, and one whose save failed is dropped, not kept in memory.
 */
export function createJsonFile<T>(file: string | undefined, parse: (raw: unknown, corrupt?: boolean) => T, label: string, o: { strict?: boolean } = {}) {
  let data = parse(undefined);
  // A change whose save failed lives in memory only; until a save succeeds the file must not replace it.
  // ponytail: while unsaved, this daemon stops merging; its next successful save writes all its data. Replay pending ops if that matters.
  let unsaved = false;
  let readFailed = false;
  let loaded = false; // data came from the file once (or the file was corrupt at start)
  // The file version `data` was read from or saved as: settings.get() runs on every tick and list, a stat is cheaper than a read and parse.
  let version: string | undefined;
  const versionOf = (f: string) => {
    const st = statSync(f);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  };
  const load = () => {
    if (!file || unsaved) return;
    try {
      const v = versionOf(file);
      if (v === version) return;
      version = undefined;
      data = parse(JSON.parse(readFileSync(file, "utf8")));
      version = v;
      readFailed = false;
      loaded = true;
    } catch (e) {
      const corrupt = e instanceof SyntaxError;
      // Missing: empty. Corrupt: the data in memory stays (an empty list would bring back removed projects); at start there is none, so `parse` decides.
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        data = parse(undefined);
        loaded = true;
      } else if (corrupt && !loaded) {
        data = parse(undefined, true);
        loaded = true;
      }
      // Corrupt or unreadable (EACCES, EISDIR, ...; then the data in memory stays): log once until a read succeeds.
      // A SyntaxError quotes the file's start (V8): log no file content (secrets.json, the JQL in settings.json) (GH-451).
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" && !readFailed) {
        readFailed = true;
        if (corrupt) console.error(`ignoring unreadable ${label} (${file}): not valid JSON`);
        else console.error(`reading ${label} failed, keeping it in memory:`, e);
      }
    }
  };
  /** Temp file (per process: two daemons must not share one) + rename: a crash during the write leaves the old file, never a truncated one. */
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    unsaved = true;
    try {
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      renameSync(tmp, file);
      try {
        version = versionOf(file);
      } catch {
        version = undefined; // read again next time
      }
    } catch (e) {
      try {
        rmSync(tmp, { force: true });
      } catch {}
      throw e;
    }
    unsaved = false;
    loaded = true;
  };
  return {
    /** The latest data; never throws. */
    get: () => (load(), data),
    /** Applies `fn` to the latest data and saves. Throws when the save fails; the change stays in memory. */
    change(fn: (d: T) => void) {
      if (o.strict) version = undefined;
      load();
      fn(data);
      try {
        save();
      } catch (e) {
        if (o.strict) (unsaved = false), (version = undefined);
        throw e;
      }
    },
  };
}
