// The Assistant's `ui_open` (docs/spec.md "Assistant: help"): the daemon broadcasts `assistant.open`; this opens that place of the app.
import type { ServerMessage } from "@claude-ui/protocol";
import { groupOf } from "./settings-group.ts";

export type AssistantOpenTarget = Extract<ServerMessage, { type: "assistant.open" }>["target"];
export type AssistantOpenActions = {
  /** Settings at the group that holds a section (a group id or an older section id). */
  openSettingsGroup(group: string): void;
  openSettings(): void;
  openSession(id: string): void;
  openFocus(): void;
  openProjectSettings(cwd: string): void;
};

export function openAssistantTarget(target: AssistantOpenTarget, a: AssistantOpenActions): void {
  if (target.kind === "settings") return target.section ? a.openSettingsGroup(groupOf(target.section)) : a.openSettings();
  if (target.kind === "session") return a.openSession(target.sessionId);
  if (target.kind === "focus") return a.openFocus();
  if (target.kind === "projectSettings") return a.openProjectSettings(target.project);
}
