// The OpenCode auto mode decision log (GH-1205, docs/spec.md "OpenCode engine" › Decision log): one JSONL file with a record per classifier verdict and per answer
// the user gave on a card auto mode handed over. `/auto-mode-eval` replays the records, `/auto-mode-improve` mines them. Lives in the daemon's config dir, never in a project.
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { configDir } from "./token.ts";

/** What the classifier answered; `none`: no answer (no model, a failed or slow call, an unreadable reply). */
export type LoggedVerdict = "allow" | "block" | "ask" | "none";

export type DecisionRecord = {
  v: 1;
  kind: "decision";
  /** ISO time. */
  at: string;
  requestId: string;
  /** The claude-ui session. */
  sessionId: string;
  /** OpenCode's session of the ask (a subagent's has its own). */
  ocSession: string;
  engine: "opencode" | "opencode2";
  /** The session's folder. */
  project: string;
  permission: string;
  patterns: string[];
  tool: string;
  /** `provider/model` the classifier ran on, when known. */
  model?: string;
  policyHash: string;
  verdict: LoggedVerdict;
  /** The default or custom block category key of a `block`. */
  category?: string;
  reason: string;
  ms: number;
  /** The exact user message sent to the classifier (project instructions snapshot, transcript, action); absent when no call was made. */
  input?: string;
};

export type LabelRecord = { v: 1; kind: "label"; at: string; requestId: string; reply: "once" | "always" | "reject" };
export type LogRecord = DecisionRecord | LabelRecord;

export type LogContents = {
  /** Oldest to newest (the rotated file first). */
  decisions: DecisionRecord[];
  /** The latest label per request id. */
  labels: Map<string, LabelRecord>;
};

export const DEFAULT_LOG_MAX_MB = 20;
const MB = 1024 * 1024;
const REPORT_EVERY_MS = 60 * 60_000;

/** `<config dir>/auto-mode-log`. Not `auto-mode`: that folder is the classifier session's own and stays empty. */
export const logDir = (env: NodeJS.ProcessEnv = process.env) => join(configDir(env), "auto-mode-log");
const logFile = (dir: string) => join(dir, "decisions.jsonl");
const rotatedFile = (dir: string) => join(dir, "decisions.1.jsonl");

/** First 12 hex characters of the policy prompt's sha256: records of one policy share it. */
export const hashPolicy = (prompt: string) => createHash("sha256").update(prompt).digest("hex").slice(0, 12);

export type DecisionLog = { /** Appends one record; never rejects. */ append(record: LogRecord): Promise<void> };

export type DecisionLogOptions = {
  dir: string;
  /** Read at each append: off writes nothing (existing files stay). */
  enabled?: () => boolean;
  /** Read at each append. */
  maxBytes?: () => number;
  /** A write failure, at most once an hour; default the daemon console. */
  onError?: (err: unknown) => void;
  now?: () => number;
};

const isCode = (err: unknown, code: string) => (err as NodeJS.ErrnoException)?.code === code;

/** Records go one after the other (one daemon writes). Past the size limit the file becomes `decisions.1.jsonl`, replacing an older one: two generations at most. */
export function createDecisionLog(o: DecisionLogOptions): DecisionLog {
  const now = o.now ?? Date.now;
  const onError = o.onError ?? ((err: unknown) => console.error("auto mode log:", (err as Error)?.message ?? err));
  let chain: Promise<void> = Promise.resolve();
  let lastReport = -Infinity;

  async function write(record: LogRecord): Promise<void> {
    const file = logFile(o.dir);
    const line = `${JSON.stringify(record)}\n`;
    await mkdir(o.dir, { recursive: true, mode: 0o700 });
    let size = 0;
    try {
      size = (await stat(file)).size;
    } catch {
      // not created yet
    }
    if (size > 0 && size + Buffer.byteLength(line) > (o.maxBytes?.() ?? DEFAULT_LOG_MAX_MB * MB)) {
      try {
        await rm(rotatedFile(o.dir), { force: true });
        await rename(file, rotatedFile(o.dir));
      } catch (err) {
        if (!isCode(err, "ENOENT")) throw err;
      }
    }
    await appendFile(file, line, { mode: 0o600 });
  }

  return {
    append(record) {
      if (o.enabled && !o.enabled()) return chain;
      chain = chain.then(() =>
        write(record).catch((err) => {
          if (now() - lastReport < REPORT_EVERY_MS) return;
          lastReport = now();
          try {
            onError(err);
          } catch {
            // best-effort
          }
        }),
      );
      return chain;
    },
  };
}

/** Reads the log and its rotated generation; missing files and malformed lines are skipped. */
export async function readDecisionLog(dir: string): Promise<LogContents> {
  const out: LogContents = { decisions: [], labels: new Map() };
  for (const file of [rotatedFile(dir), logFile(dir)]) {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: Partial<LogRecord>;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      if (rec.kind === "decision" && typeof rec.requestId === "string") out.decisions.push(rec as DecisionRecord);
      else if (rec.kind === "label" && typeof rec.requestId === "string" && typeof rec.reply === "string") out.labels.set(rec.requestId, rec as LabelRecord);
    }
  }
  return out;
}

const shared = new Map<string, DecisionLog>();
/** The daemon's one log per folder, following the settings (`opencode.autoModeLog`, `opencode.autoModeLogMaxMB`). */
export function sharedDecisionLog(settings: () => { autoModeLog?: boolean; autoModeLogMaxMB?: number }): DecisionLog {
  const dir = logDir();
  let log = shared.get(dir);
  if (!log) shared.set(dir, (log = createDecisionLog({ dir, enabled: () => settings().autoModeLog !== false, maxBytes: () => (settings().autoModeLogMaxMB ?? DEFAULT_LOG_MAX_MB) * MB })));
  return log;
}
/** Whether the log is on (the setting). */
export const decisionLogOn = (settings: () => { autoModeLog?: boolean }) => settings().autoModeLog !== false;
