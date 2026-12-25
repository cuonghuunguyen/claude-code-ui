// `<config dir>/desktop-daemon.log`: the daemon's output and the app's own marks (rotated at 5 MB, one old file).
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

const MAX = 5 * 1024 * 1024;
const started = Date.now();
let file: string | undefined;

export function setLogDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  file = join(dir, "desktop-daemon.log");
}
export const logPath = () => file;

export function logText(text: string) {
  if (!file) return;
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX) renameSync(file, `${file}.1`);
    appendFileSync(file, text, { mode: 0o600 });
  } catch {
    // A full disk must not end the app.
  }
}

/** An app-side mark with the milliseconds since the start: `[app] t+1234ms <what> @<unix ms>`. */
export function mark(what: string) {
  const line = `[app] t+${Date.now() - started}ms ${what} @${Date.now()}`;
  console.error(`claude-ui: ${line}`);
  logText(`\n${line}\n`);
}
