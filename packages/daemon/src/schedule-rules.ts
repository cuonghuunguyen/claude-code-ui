// The rules of a scheduled run that nobody watches (docs/spec.md "Unattended runs").
import { scheduledNoteHead } from "@claude-ui/protocol";

export const PERMISSION_TIMEOUT_MINUTES = 30;
export const FAILURES_MAX = 3;
export const CHECK_TIMEOUT_MS = 60_000;
const MARKER = "NOTHING_TO_REPORT";

export const runNote = (task: string) => `${scheduledNoteHead(task)} This run started on a schedule and no user is present. Do not ask questions unless you cannot go on without an answer.
If there is nothing the user must know or act on, the last line of your last message must be exactly:
${MARKER}
This includes a check that found no problem and a search that found nothing new; you may write a short summary above that line. Never write that line when you found something, changed something, failed or could not finish.`;

/** The last non-empty line is the marker, Markdown emphasis around it allowed. */
export const nothingToReport = (text?: string) => /^[\s>*_`"]*NOTHING_TO_REPORT[\s*_`".]*$/.test(text?.trimEnd().split("\n").at(-1) ?? "");

export const minutesText = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;

export const timeoutMessage = (minutes: number) =>
  `No user was available to answer this request within ${minutesText(minutes)}, so claude-ui denied it (scheduled run). Do not ask for it again: go on without it, and say in your last message what you could not do.`;
