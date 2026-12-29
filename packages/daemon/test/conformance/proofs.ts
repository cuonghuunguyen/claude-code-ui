// The proof of every support-table feature (ADR 0012): a scenario of scenarios.ts, a check of conformance.test.ts, or "flag only" with the reason the feature
// has no behaviour of an Engine session to run. `Record<Feature, Proof>` fails to compile when a feature has no entry; conformance.test.ts fails when an entry names nothing.
import type { Feature } from "@claude-ui/protocol";

export type Proof = { scenario: string } | { check: string } | { flagOnly: string };

/** The names of the checks that prove a feature (each is a test of the `describe.each` of every adapter). */
export const CHECKS = {
  deniedRetry: "Allow and retry follows its support table entry",
  agents: "agents follow the support table entry",
  effort: "effort follows the support table entry",
  contextUsage: "context usage follows the support table entry",
  review: "the /review command follows the support table entry",
  goal: "the /goal command follows the support table entry",
} as const;

export const PROOFS: Record<Feature, Proof> = {
  shell: { scenario: "bash mode" },
  permissions: { scenario: "permission request allowed once" },
  questions: { scenario: "question answered" },
  interrupt: { scenario: "interrupt ends the turn" },
  subagents: { scenario: "subagent run with child tool calls" },
  backgroundSubagents: { scenario: "background subagent reports back" },
  inlineTask: { scenario: "inline task with child tool calls" },
  forkRun: { scenario: "fork run with child tool calls" },
  rewind: { scenario: "rewind the conversation to a prompt" },
  fileRewind: { scenario: "rewind the files and the conversation to a prompt" },
  steering: { scenario: "steering message while a turn runs" },
  deniedRetry: { check: CHECKS.deniedRetry },
  agents: { check: CHECKS.agents },
  effort: { check: CHECKS.effort },
  contextUsage: { check: CHECKS.contextUsage },
  review: { check: CHECKS.review },
  goal: { check: CHECKS.goal },
  forkSession: { flagOnly: "Fork is a catalogue call (fork), not a call of the running EngineSession." },
  share: { flagOnly: "Sharing is a catalogue call to OpenCode's share service, not a Session behaviour." },
  aside: { flagOnly: "The Aside is a forked Session the daemon opens (aside.open, the catalogue's forkForAside), not a call of the running EngineSession." },
  forkAt: { flagOnly: "Fork from a prompt is a catalogue call (fork), not a call of the running EngineSession." },
  planMeter: { flagOnly: "Usage is read per engine login by the daemon (plan-usage.ts, codex-usage.ts), not by a Session." },
  account: { flagOnly: "The account is a daemon setting chosen when a query starts, not a Session behaviour." },
  providers: { flagOnly: "Provider sign-in and the model list are catalogue calls per Side, not a Session behaviour." },
  quickCompact: { flagOnly: "Quick compact is a catalogue call (quickCompact), not a Session behaviour." },
  quickCompactInPlace: { flagOnly: "Quick compact is a catalogue call (quickCompact) that writes the session's store (Claude: appends to the transcript of the stopped CLI; OpenCode 1: inserts rows into opencode.db), not a call of the running EngineSession; no recording shows it." },
  quickCompactKeepsTasks: { flagOnly: "Whether background tasks survive the compact follows from how it is written (Claude stops the CLI; OpenCode 1 writes the database while its server runs on); no recording shows it." },
  idleStop: { flagOnly: "Which work Stop ends on an idle session is decided in the engine's interrupt(); the tests of each engine cover it." },
  slashCommands: { flagOnly: "Nothing reads the flag: the web app offers the `/` menu from the session's `commands` part, whatever the flag says. Removing it changes the wire type (its own issue)." },
};
