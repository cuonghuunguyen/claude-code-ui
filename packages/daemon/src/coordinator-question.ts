import { uptime } from "node:os";
import { QUESTION_ANSWER, type Question } from "@claude-ui/protocol";

/** A daemon's claim of a stored detached question (GH-1077): it delivers the answer. `at`: when it claimed (ms since epoch). */
export type QuestionClaim = { pid: number; at: number };

/**
 * Whether `claim` still holds: its daemon process runs (signal 0; EPERM = runs as another user). A claim from before the last boot, or one with this
 * process's pid made before this process started, is void: the pid was reused after a crash.
 */
export type ClaimEnv = { pid: number; startedAt: number; bootAt: number; /** Throws when the process does not run (process.kill with signal 0). */ kill: (pid: number, signal: 0) => unknown };
export function claimLive(claim: QuestionClaim | undefined, env: ClaimEnv = { pid: process.pid, startedAt: performance.timeOrigin, bootAt: Date.now() - uptime() * 1000, kill: (pid, signal) => process.kill(pid, signal) }): boolean {
  if (!claim || claim.at < env.bootAt) return false;
  if (claim.pid === env.pid) return claim.at >= env.startedAt;
  try {
    env.kill(claim.pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The tool result of a coordinator's own AskUserQuestion: the card stays open for the user, the answer arrives later as a prompt. */
export const DETACHED_RESULT = `Not answered yet: the question was sent to the user. The answer arrives later as a new message starting with ${QUESTION_ANSWER}. Do not wait for it or guess it: continue only work that does not depend on it, else end your turn.`;

/** The prompt that delivers the user's answer (or dismissal) of a detached question; `answers`: question text -> answer, none = dismissed. */
export function answerPrompt(questions: Question[], answers?: Record<string, string>): string {
  if (!answers || !Object.keys(answers).length) return `${QUESTION_ANSWER} The user dismissed your question without an answer: ${questions.map((q) => `"${q.question}"`).join(", ")}.`;
  return `${QUESTION_ANSWER} The user answered your question: ${questions.map((q) => `"${q.question}"="${answers[q.question] ?? "(no answer)"}"`).join(", ")}.`;
}
