import type { EngineCapabilities } from "./wire.ts";

/** A feature an Engine adapter has or lacks (ADR 0012). Each feature the conformance suite covers is one name. `shell`, `rewind` and `steering` set the capability flag of the same name (`FLAG_OF`); `permissions`, `questions`, `interrupt`, `subagents`, `inlineTask`, `forkRun` and `deniedRetry` have no flag: the web shows the first five on every adapter, the daemon offers its `fork` tool by Engine, and the web shows Allow and retry on a call auto mode denied, which only Claude produces. */
export type Feature = "shell" | "permissions" | "questions" | "interrupt" | "deniedRetry" | "subagents" | "inlineTask" | "forkRun" | "rewind" | "steering";

/** `supported`: the adapter has it and the conformance suite proves it. `gap`: it does not, with the reason it does not. */
export type Support = "supported" | { gap: string };

/** What one adapter supports. Every adapter has an entry for every Feature: a missing entry is a type error, not a silent gap. */
export type SupportTable = Record<Feature, Support>;

export const isSupported = (s: Support): s is "supported" => s === "supported";

/** The gap's reason; undefined when supported. */
export const gapReason = (s: Support): string | undefined => (isSupported(s) ? undefined : s.gap);

/** The wire flag a feature sets; a feature without one is table-only. Other flags stay in `rest` until their feature joins the table. */
export const FLAG_OF = { shell: "shell", rewind: "rewind", steering: "steering" } as const satisfies Partial<Record<Feature, keyof EngineCapabilities>>;
type DerivedFlag = (typeof FLAG_OF)[keyof typeof FLAG_OF];

/** The capabilities of an adapter: every flag of `FLAG_OF` derives from the table, the rest is the adapter's own. */
export const capabilitiesFromSupport = (table: SupportTable, rest: Omit<EngineCapabilities, DerivedFlag>): EngineCapabilities => {
  const flags = Object.fromEntries(Object.entries(FLAG_OF).map(([f, flag]) => [flag, isSupported(table[f as Feature])]));
  return { ...rest, ...flags } as EngineCapabilities;
};
