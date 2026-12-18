// Pure parts of the new-session tab (App.tsx NewSession) and its Svelte port.
import { DEFAULT_ENGINE, PERMISSION_MODES, type AgentInfo, type Effort, type Engine, type EngineCapabilities, type ModelInfo, type PermissionMode } from "@claude-ui/protocol";
import type { SignalItem } from "./signal.ts";
import { t as tt } from "./i18n.ts";

/** `draft`: the new-session tab's upload token (upload-owner.ts), claimed by session.create. */
export type StartOptions = { model: string; mode: PermissionMode; effort: Effort; draft?: string; engine?: Engine; /** OpenCode: the agent the session starts as. */ agent?: string };
/** What starts a session: a first prompt, or a bash mode command (`!` in the first prompt box). */
export type FirstMessage = { text: string; images: string[] } | { command: string };
/** The mode a new-session draft starts in: config when the Engine offers it (OpenCode, GH-705), else the settings default when offered, else Ask. */
export const draftStartMode = (modes: PermissionMode[], defaultMode: PermissionMode): PermissionMode => (modes.includes("config") ? "config" : modes.includes(defaultMode) ? defaultMode : modes.includes("default") ? "default" : modes[0]!);
export const NEW_SESSION_MODES = PERMISSION_MODES.filter((m) => m !== "bypassPermissions");
/** `model` and `effort` absent: not picked in the tab, the Project's settings or Default apply (draftStart). */
export type DraftPick = Omit<StartOptions, "mode" | "model" | "effort"> & { mode?: PermissionMode; model?: string; effort?: Effort };
export const NEW_DRAFT: DraftPick = {};
export const projectEngines = (list: { engine: Engine }[]): Engine[] => (list.length ? list.map((e) => e.engine) : [DEFAULT_ENGINE]);
export const autoUnavailable = (models: ModelInfo[], model: string) => tt("app.main.autoUnavailable", { model: models.find((m) => m.value === model)?.displayName ?? model });

/** The Engine of a draft. */
export const draftEngine = (draft: { engine?: Engine }): Engine => draft.engine ?? DEFAULT_ENGINE;

/** Start errors of the OpenCode engine (missing, too old, failed to start, OpenCode 2 not supported yet): shown under the chips with the way to fix it. */
export const isEngineStartError = (code: string | undefined) => code === "opencode_missing" || code === "opencode_old" || code === "opencode_failed" || code === "opencode_v2_unsupported";

/** The agent the chooser shows: the pick, else the first agent of the list (OpenCode's default agent), else build; until the list arrives (or when it failed) the pick. Engines without agents: none. */
export const agentOfDraft = (caps: EngineCapabilities | undefined, pick: string | undefined, agentList: AgentInfo[]): string | undefined =>
  caps?.agents ? (pick && (!agentList.length || agentList.some((a) => a.name === pick)) ? pick : (agentList[0]?.name ?? "build")) : undefined;

/** Key of a timeline item (a part, or a signal-only fold). */
export const timelineKey = (item: SignalItem) => (item.kind === "part" ? item.part.id : item.id);

/**
 * The folder a new-session draft starts in. An explicit `cwd` wins (only the Assistant group's "+" passes the Assistant folder); otherwise the
 * active session's folder when startable, else the draft's current one. The Assistant folder is never a default: the generic New session starts in a project.
 */
export const defaultDraftCwd = (o: { cwd?: string; activeCwd?: string; startable: string[]; assistantCwd?: string; current?: string }): string | undefined =>
  o.cwd ?? (o.activeCwd && o.activeCwd !== o.assistantCwd && o.startable.includes(o.activeCwd) ? o.activeCwd : undefined) ?? (o.current !== o.assistantCwd ? o.current : undefined);

/** The picks of an Assistant draft: Claude only; a model or effort picked for another Engine is dropped (it would not exist on Claude). */
export function assistantPick<T extends { engine?: Engine; model?: string; effort?: Effort }>(pick: T): T {
  if (!pick.engine || pick.engine === "claude") return { ...pick, engine: "claude" };
  return { ...pick, engine: "claude", model: undefined, effort: undefined };
}
