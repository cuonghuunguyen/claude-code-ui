import type { EngineCapabilities } from "./wire.ts";

/**
 * A feature an Engine adapter has or lacks (ADR 0012). Each feature the conformance suite covers is one name. Every feature in `FLAG_OF` sets the capability flag it maps to;
 * `permissions`, `questions`, `interrupt`, `subagents`, `backgroundSubagents`, `inlineTask`, `forkRun` and `fileRewind` have no flag: the web shows the first six on every adapter,
 * the daemon offers its `fork` tool by Engine, and a rewind that restores files is offered when the preview says so. `deniedRetry` sets the flag that shows Allow and retry on a call auto mode denied
 * (OpenCode's auto mode denies calls too, but has no Allow and retry).
 * `aside` names the wire flag `fork` (the Aside, a forked Session; not a Fork run); `forkAt` is Fork from a prompt, `forkSession` the fork of a whole session.
 * `review` and `goal` are the `/review` and `/goal` commands of a session.
 */
export type Feature =
  | "shell" | "permissions" | "questions" | "interrupt" | "deniedRetry" | "subagents" | "backgroundSubagents" | "inlineTask" | "forkRun" | "rewind" | "fileRewind" | "steering"
  | "effort" | "aside" | "forkAt" | "agents" | "contextUsage" | "planMeter" | "account" | "providers" | "slashCommands" | "quickCompact" | "quickCompactInPlace" | "quickCompactKeepsTasks" | "share" | "idleStop" | "forkSession" | "review" | "goal";

/** `supported`: the adapter has it and the conformance suite proves it. `gap`: it does not, with the reason it does not. */
export type Support = "supported" | { gap: string };

/** What one adapter supports. Every adapter has an entry for every Feature: a missing entry is a type error, not a silent gap. */
export type SupportTable = Record<Feature, Support>;

export const isSupported = (s: Support): s is "supported" => s === "supported";

/** The gap's reason; undefined when supported. */
export const gapReason = (s: Support): string | undefined => (isSupported(s) ? undefined : s.gap);

/** The wire flag a feature sets; a feature without one is table-only. Every boolean flag of `EngineCapabilities` is the value of one entry. */
export const FLAG_OF = {
  shell: "shell", deniedRetry: "deniedRetry", rewind: "rewind", steering: "steering", effort: "effort", aside: "fork", forkAt: "forkAt", share: "share", forkSession: "forkSession", review: "review", goal: "goal", agents: "agents", contextUsage: "contextUsage", planMeter: "planMeter", account: "account", providers: "providers", slashCommands: "slashCommands", quickCompact: "quickCompact", quickCompactInPlace: "quickCompactInPlace", quickCompactKeepsTasks: "quickCompactKeepsTasks", idleStop: "idleStop",
} as const satisfies Partial<Record<Feature, keyof EngineCapabilities>>;
type DerivedFlag = (typeof FLAG_OF)[keyof typeof FLAG_OF];

/** The boolean fields of `EngineCapabilities` that no feature sets: none, or this file does not compile. */
type UnmappedFlags = Exclude<{ [K in keyof EngineCapabilities]-?: NonNullable<EngineCapabilities[K]> extends boolean ? K : never }[keyof EngineCapabilities], DerivedFlag>;
const _everyFlagHasAFeature: [UnmappedFlags] extends [never] ? true : never = true;
void _everyFlagHasAFeature;

/** The capabilities of an adapter: every boolean flag derives from the table (`FLAG_OF`); the adapter writes only data. */
export const capabilitiesFromSupport = (table: SupportTable, rest: Pick<EngineCapabilities, "permissionModes" | "config" | "modelList" | "appCommands">): EngineCapabilities => {
  const flags = Object.fromEntries(Object.entries(FLAG_OF).map(([f, flag]) => [flag, isSupported(table[f as Feature])]));
  return { ...rest, ...flags } as EngineCapabilities;
};
