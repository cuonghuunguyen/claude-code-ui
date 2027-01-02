// What the Assistant may give a session or a Scheduled task: Engine, model and Permission mode, never above its own.
import type { Sessions } from "../sessions.ts";
import type { Engine, PermissionMode } from "@claude-ui/protocol";
import { AGENT_COMMAND_REFUSAL, matchAutoModeCommand } from "../auto-mode-commands.ts";
import { ToolError } from "../daemon-mcp.ts";
import { CODEX_DONT_ASK, workerMode } from "../orchestration.ts";
import type { AssistantDeps } from "./deps.ts";

export const MODES = ["default", "acceptEdits", "plan", "auto"] as const;
export const ENGINE_NAMES: Record<Engine, string> = { claude: "Claude", opencode: "OpenCode", codex: "Codex" };

export function runSettings(deps: Pick<AssistantDeps, "models"> & { sessions: Pick<Sessions, "get">; catalogues: Pick<AssistantDeps["catalogues"], "byName"> }, ownMode?: (id: string) => PermissionMode) {
  const assistantMode = (id: string): PermissionMode => deps.sessions.get(id)?.info().permissionMode ?? "default";
  const modelRow = (m = "default") => deps.models().find((r) => r.value === m || r.resolvedModel === m);
  const unknownModel = (m?: string) => m !== undefined && deps.models().length > 0 && !modelRow(m);

  /** Why no session starts on `engine` now: the tools of a running Assistant are fixed, so its schema names every Engine. */
  const engineOff = (engine: Engine) => {
    const c = deps.catalogues.byName(engine);
    if (!c) return `This daemon has no ${ENGINE_NAMES[engine]}.`;
    const off = c.off?.();
    return off && `${off.message} Only the user can turn it on.`;
  };

  /** The model and mode to use, for session `from`; throws the refusal. `autoModel`: the model that runs when `model` is not given. */
  function resolve(from: string, a: { engine: Engine; model?: string; mode?: PermissionMode; prompt?: string; autoModel?: string }): { model?: string; mode: PermissionMode; note?: string } {
    const claude = a.engine === "claude";
    // The other Engines know their own models: a wrong one fails there.
    if (claude && unknownModel(a.model)) throw new ToolError(`Unknown model ${a.model}. Valid values: ${deps.models().map((r) => r.value).join(", ")}.`);
    if (a.prompt !== undefined && matchAutoModeCommand(a.prompt)) throw new ToolError(AGENT_COMMAND_REFUSAL);
    const model = claude && a.model !== undefined ? (modelRow(a.model)?.value ?? a.model) : a.model;
    const { mode, note } = workerMode((ownMode ?? assistantMode)(from), a.mode, !claude || !!modelRow(model ?? a.autoModel)?.supportsAutoMode, deps.models().length > 0, false, a.engine === "opencode");
    if (a.engine === "codex" && mode === "dontAsk") throw new ToolError(CODEX_DONT_ASK);
    return { model, mode, ...(note && { note }) };
  }

  return { assistantMode, modelRow, unknownModel, engineOff, resolve };
}
