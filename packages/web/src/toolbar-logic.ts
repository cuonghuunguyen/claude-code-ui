// Pure helpers of the prompt toolbar (no React); toolbar.tsx and the Svelte port import them.
import { ALL_CAPABILITIES, permissionModesFor, type EngineCapabilities, type ModelInfo, type PermissionMode } from "@claude-ui/protocol";
import { t } from "./i18n.ts";
import { keyText } from "./shortcuts.ts";

/** Shift+Tab: the next mode in Claude Code's order, wrapping around. Don't ask is only chosen from the picker: a silently denying mode must not be entered by accident. */
export const nextMode = (modes: PermissionMode[], mode: PermissionMode) => {
  const cycle: PermissionMode[] = modes.filter((m) => m !== "dontAsk");
  return cycle[(cycle.indexOf(mode) + 1) % cycle.length] ?? mode;
};

/** OpenCode shows agent names capitalized (build -> Build). */
/** OpenCode's default primary agent: shown until the session reports its agent. */
export const DEFAULT_AGENT = "build";
export const agentLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Shift+Tab in a session with agents: the next agent in the Engine's order, wrapping around; an unknown current agent gives the first. */
export const nextAgent = (agents: string[], agent: string) => (agents.length ? agents[(agents.indexOf(agent) + 1) % agents.length]! : agent);

/** "Default (recommended)" -> "Default model": the picker label on a phone, where the toolbar has no room for the note. Only that note goes; one that names the model (a context size) stays. "Default" alone would read like the effort chooser beside it. */
export const shortModel = (name: string) => {
  const short = name.replace(/\s*\(recommended\)\s*$/i, "") || name;
  return short === "Default" ? t("app.toolbar.defaultModel") : short;
};

/** The modes a session offers now: SessionInfo.permissionModes is from the last reply; auto follows the current model, which another client can change. `caps`: the session's Engine. */
export const modesOf = (offered: PermissionMode[], model: string, models: ModelInfo[], caps: EngineCapabilities = ALL_CAPABILITIES) =>
  offered.length && models.length ? permissionModesFor({ allowBypass: offered.includes("bypassPermissions"), supportsAuto: models.some((m) => m.value === model && m.supportsAutoMode), modes: caps.permissionModes }) : offered;

// OpenCode ghost-muted ButtonV2: 28px (44px on touch screens), padding 0 11px, 13px/20px weight 440, focus outline 2px offset 2px.
// Focus outline uses --info (3:1 on every surface; OpenCode's #7698fd is 2.8:1 on white). `!`: SelectTrigger's data-[size] height has higher specificity.
export const FOCUS = "outline-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
export const GHOST = `h-7! cursor-pointer gap-1.5 rounded-md border-0 bg-transparent px-[11px] text-muted-foreground text-sm font-normal tracking-[-0.04px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground pointer-coarse:h-11! dark:bg-transparent ${FOCUS}`;

/** Consecutive items of one group, in order; items without a group form runs of their own. */
export const runs = <T extends { group?: string }>(items: T[]) =>
  items.reduce<[string | undefined, T[]][]>((acc, i) => {
    const last = acc.at(-1);
    if (last && last[0] !== undefined && last[0] === i.group) last[1].push(i);
    else if (last && i.group === undefined && last[0] === undefined) last[1].push(i);
    else acc.push([i.group, [i]]);
    return acc;
  }, []);

/** Rich popup row (project, tab): 28px, 44px on touch; grows with a second line of text. */
export const ROW = "min-h-7 cursor-pointer gap-2 rounded-sm py-1 pr-8 pl-3 font-normal pointer-coarse:min-h-11 data-[selected]:font-medium";

/** The model chooser shows a search field from this many models on (provider lists are long, GH-680). */
export const SEARCH_FROM = 8;

export const SEND_BASE = `relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-linear-to-b from-white/20 to-transparent shadow-button-contrast ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:size-11 max-md:size-11`;

/** The tooltip above the send button while the box has input and a turn runs: Enter does the setting's action, Alt+Enter the other (none without a queue). A shell command can only queue. */
export function sendHint({ steer, canQueue, queue, shell }: { steer: boolean; canQueue: boolean; queue: boolean; shell?: boolean }): string {
  if (!steer || !canQueue) return "";
  const alt = keyText("alt+enter");
  const enter = keyText("enter");
  if (shell) return t("app.toolbar.hintQueueCommand", { enter });
  return t(queue ? "app.toolbar.hintQueueSteer" : "app.toolbar.hintSteerQueue", { enter, alt });
}

