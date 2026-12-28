// The Assistant's tools: one array per slice module, so slices (docs/spec.md "Assistant") never edit the same lines.
import type { DaemonToolGroup } from "../daemon-mcp.ts";
import type { Access } from "./access.ts";
import type { AssistantDeps } from "./deps.ts";
import { notesTools } from "./notes.ts";
import { observeTools } from "./observe.ts";
import { driveTools } from "./drive.ts";
import { scheduleTools } from "./schedule.ts";
import type { Watch } from "./watch.ts";
import { settingsTools } from "./settings.ts";
import { modsTools } from "./mods.ts";
import { helpTools } from "./help.ts";
import { debugTools } from "./debug.ts";
import { accessTools } from "./access-tools.ts";

export type AssistantTool = DaemonToolGroup["tools"][number];
/** A slice module's tools. */
export type AssistantToolSet = (deps: AssistantDeps, access: Access) => AssistantTool[];

export const assistantTools = (deps: AssistantDeps, access: Access, watch: Watch): AssistantTool[] => [
  ...notesTools(deps.assistantDir),
  ...observeTools(deps, access),
  ...driveTools(deps, access),
  ...scheduleTools(deps, access),
  ...watch.tools,
  ...settingsTools(deps, access),
  ...modsTools(deps, access),
  ...helpTools(deps, access),
  ...debugTools(deps, access),
  ...accessTools(deps, access),
];
