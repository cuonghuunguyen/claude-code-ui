import { ALL_CAPABILITIES, type Effort, type EngineCapabilities, type ModelInfo, type PermissionMode } from "@claude-ui/protocol";
import type { Key } from "./i18n.ts";

/** Claude Code's names for the modes (config is OpenCode's); `short` fits the toolbar on a phone. */
export const MODE_KEYS: Record<PermissionMode, { label: Key; short: Key }> = {
  config: { label: "app.toolbar.mode.config", short: "app.toolbar.modeShort.config" },
  default: { label: "app.toolbar.mode.default", short: "app.toolbar.modeShort.default" },
  acceptEdits: { label: "app.toolbar.mode.acceptEdits", short: "app.toolbar.modeShort.acceptEdits" },
  plan: { label: "app.toolbar.mode.plan", short: "app.toolbar.modeShort.plan" },
  bypassPermissions: { label: "app.toolbar.mode.bypassPermissions", short: "app.toolbar.modeShort.bypassPermissions" },
  auto: { label: "app.toolbar.mode.auto", short: "app.toolbar.modeShort.auto" },
  dontAsk: { label: "app.toolbar.mode.dontAsk", short: "app.toolbar.modeShort.dontAsk" },
};

export const EFFORT_LABEL: Record<Effort, Key> = {
  default: "app.toolbar.effort.default",
  low: "app.toolbar.effort.low",
  medium: "app.toolbar.effort.medium",
  high: "app.toolbar.effort.high",
  xhigh: "app.toolbar.effort.xhigh",
  max: "app.toolbar.effort.max",
};

/** The model's effort levels plus "default"; none when the model does not support effort or the Engine has no effort (the chooser is hidden). */
export function effortOptions(models: ModelInfo[], model: string, caps: EngineCapabilities = ALL_CAPABILITIES): Effort[] {
  if (!caps.effort) return [];
  const m = models.find((x) => x.value === model);
  return m?.supportsEffort && m.supportedEffortLevels?.length ? ["default", ...m.supportedEffortLevels] : [];
}
