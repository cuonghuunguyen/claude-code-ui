// Pure parts of the permission panel (no React): shared by permission.tsx and the Svelte port.
import type { PermissionUpdate } from "@claude-ui/protocol";
import { t as tr } from "./i18n.ts";
import type { PermissionRequest } from "./store.ts";

export type PermissionAnswer = {
  decision: "allow" | "allow_always" | "deny";
  ruleIndex?: number;
  message?: string;
  updatedInput?: Record<string, unknown>;
};

/** The input field the user may edit before accepting (docs/spec.md "Permission bridge" 4). */
export const EDIT_FIELD: Record<string, string> = { Edit: "new_string", Write: "content" };

export const proposed = (part: PermissionRequest) => {
  const v = (part.input as Record<string, unknown> | null)?.[EDIT_FIELD[part.tool]];
  return typeof v === "string" ? v : undefined;
};

/** The full input with the edited content, or undefined when unchanged (then Yes behaves as a normal Yes). */
export function editedInput(part: PermissionRequest, draft: string): Record<string, unknown> | undefined {
  const field = EDIT_FIELD[part.tool];
  const old = proposed(part);
  return old === undefined || draft === old ? undefined : { ...(part.input as Record<string, unknown>), [field]: draft };
}

/** A batch card's answer input (GH-1288): undefined when every row is ticked (a plain Yes); else the input with only the ticked items and the dropped row ids in `unticked`. */
export function pickedInput(part: PermissionRequest, ticked: boolean[]): Record<string, unknown> | undefined {
  const b = part.batch;
  const input = part.input as Record<string, unknown>;
  const all = input?.[b?.key ?? ""];
  if (!b || !Array.isArray(all) || ticked.every(Boolean)) return undefined;
  return { ...input, [b.key]: all.filter((_, i) => ticked[i]), unticked: b.rows.filter((_, i) => !ticked[i]).map((r) => r.id), ...(b.token && { untickedToken: b.token }) };
}

/** A suggested rule as Claude Code writes it, e.g. `Bash(npm test:*)`. */
export function ruleLabel(s: PermissionUpdate, t: typeof tr = tr): string {
  switch (s.type) {
    case "addRules":
    case "replaceRules":
    case "removeRules":
      return s.rules.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)).join(", ");
    case "addDirectories":
    case "removeDirectories":
      return s.directories.join(", ");
    case "setMode":
      return s.mode === "acceptEdits" ? t("session.permission.rule.allEdits") : t("session.permission.rule.mode", { mode: s.mode });
  }
}

export const inputText = (input: unknown) => {
  const command = (input as { command?: unknown } | null)?.command;
  return typeof command === "string" ? command : JSON.stringify(input, null, 2);
};

/** ExitPlanMode's plan (markdown), shown with Claude Code's plan approval options. */
export const planOf = (part: PermissionRequest) => {
  if (part.tool !== "ExitPlanMode") return undefined;
  // The daemon's `plan` is display data (the plan file folded as the Plan pane does: planOfCall); the CLI's input has none or a plan read before an Edit of the same message ran.
  const plan = part.plan || (part.input as { plan?: unknown } | null)?.plan;
  return typeof plan === "string" && plan ? plan : undefined;
};

/** Dock tray (OpenCode DockTray): actions right-aligned under the dock body. */
export const DOCK = "flex flex-col overflow-hidden rounded-xl border bg-card text-sm shadow-sm";
export const TRAY = "@container flex flex-wrap items-center justify-end gap-2 border-t bg-muted px-2 py-2 max-md:[&_button]:h-11 pointer-coarse:[&_button]:h-11";

