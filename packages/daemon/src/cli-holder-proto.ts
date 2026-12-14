// The CLI holder's wire contract (docs/spec.md "CLI holder", ADR 0017), shared by the holder process and the daemon's client. Erasable TypeScript only.
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Holder schema range: bump `max` when an op or a frame is added, `min` when one is dropped. A daemon drives a holder whose range overlaps its own. */
export type Schema = readonly [number, number];
export const HOLDER_SCHEMA: Schema = [1, 1];
export const schemaOverlap = (a: Schema, b: Schema) => a[0] <= b[1] && b[0] <= a[1];

/** First line of every connection, daemon -> holder. `hello` and the `closeAll` op are frozen across schemas: any daemon can end a holder's CLIs. */
export type HolderOp =
  | { op: "spawn"; key: string; command: string; args: string[]; cwd?: string; env: Record<string, string | undefined>; idleCloseMinutes: number }
  | { op: "attach"; key: string }
  | { op: "list" }
  | { op: "closeAll" };
export type Hello = { hello: { schema: Schema; token: string } } & HolderOp;

/** One CLI the holder keeps, as `list` reports it. */
export type HeldEntry = { key: string; pid: number; build: string; state: "running" | "waiting" | "idle"; background: boolean; attached: boolean; windowStart: number; uuids: string[]; truncated: boolean };

/** First line of every answer, holder -> daemon. Without `ok`, `list`, `gone` or `error`: the schemas do not overlap (the holder then ends the connection). */
export type Ready = { ready: { schema: Schema; build: string; pid: number }; ok?: true; pid?: number; replay?: number; /** The CLI's turn state at the attach (after the replay lines). */ state?: "running" | "waiting" | "idle"; list?: HeldEntry[]; gone?: true; error?: string };

/** In-band lines on a CLI connection: daemon -> holder (the CLI never sees them), and the holder's last line before it ends the connection. */
export const EOF_LINE = '{"type":"holder_eof"}';
export const killLine = (signal: string) => JSON.stringify({ type: "holder_kill", signal });
export const EXIT_PREFIX = '{"type":"holder_exit"';
/** A /clear moved the CLI to the session `key`: the holder keys it by that id from now on. */
export const REKEY_PREFIX = '{"type":"holder_rekey"';
export const rekeyLine = (key: string) => JSON.stringify({ type: "holder_rekey", key });
export const exitLine = (code: number | null, signal: string | null) => JSON.stringify({ type: "holder_exit", code, signal });

const hash8 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);

/**
 * Where the holder of `configDir`, `build` and schema `s` listens: a named pipe on Windows, else a Unix socket in a private folder of the temp dir
 * (short: sun_path holds 104 bytes on macOS). One holder per build: an older build's holder keeps only its own CLIs and exits once they end.
 */
export function holderSocket(configDir: string, build: string, s: number, platform: string = process.platform, uid: number = process.getuid?.() ?? 0, tmp: string = tmpdir()) {
  if (platform === "win32") return `\\\\.\\pipe\\claude-ui-holder-${hash8(configDir)}-${hash8(build)}-s${s}`;
  return join(tmp, `claude-ui-${uid}`, `holder-${hash8(configDir)}-${hash8(build)}-s${s}.sock`);
}

/** The holder's record (pid, build, socket, token, schema; mode 0600) in the config dir. */
export const holderFile = (configDir: string, build: string, s: number) => join(configDir, `holder-s${s}-${hash8(build)}.json`);
export const HOLDER_FILE = /^holder-s(\d+)-[0-9a-f]{8}\.json$/;
export type HolderRecord = { pid: number; build: string; socket: string; token: string; schema: Schema };
