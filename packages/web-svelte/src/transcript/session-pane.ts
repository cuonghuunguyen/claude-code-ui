// Pure helpers of session-pane.svelte copied from non-exported code of the React files (App.tsx, toolbar.tsx). Run and todo logic: @web/agents-runs.ts, @web/todo-dock-logic.ts.
import { ALL_CAPABILITIES, ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, permissionModesFor, QUESTION_ANSWER, type EngineCapabilities, type ModelInfo, type PermissionMode } from "@claude-ui/protocol";

/** The marker a coordinator's daemon-sent message starts with (a worker notice or a keep-warm message), else undefined (App.tsx). */
export const noticeMarker = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER].find((m) => text.startsWith(m));

/** The modes a session offers now (toolbar.tsx): auto follows the current model, which another client can change. */
export const modesOf = (offered: PermissionMode[], model: string, models: ModelInfo[], caps: EngineCapabilities = ALL_CAPABILITIES) =>
  offered.length && models.length ? permissionModesFor({ allowBypass: offered.includes("bypassPermissions"), supportsAuto: models.some((m) => m.value === model && m.supportsAutoMode), modes: caps.permissionModes }) : offered;

/** Elements a pane's Esc handler treats as zones: an Aside popup, a docked session, a dock tab button (App.tsx). */
export const ZONE = "[data-aside-popup],[data-docked-session],[data-docked-tab]";
