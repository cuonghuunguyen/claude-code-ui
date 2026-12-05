// Icons of the permission modes (toolbar.tsx MODE_LABEL: `Icon`); the labels are `MODE_KEYS` of @web/toolbar-options.ts.
import type { Component } from "svelte";
import type { PermissionMode } from "@claude-ui/protocol";
import FilePenIcon from "@lucide/svelte/icons/file-pen";
import ListTodoIcon from "@lucide/svelte/icons/list-todo";
import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
import ShieldBanIcon from "@lucide/svelte/icons/shield-ban";
import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
import ShieldIcon from "@lucide/svelte/icons/shield";
import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
import { MODE_KEYS } from "@web/toolbar-options.ts";

type Icon = Component<{ class?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/** Claude Code's names for the modes (config is OpenCode's); `short` fits the toolbar on a phone. */
export const MODE_LABEL: Record<PermissionMode, { label: (typeof MODE_KEYS)[PermissionMode]["label"]; short: (typeof MODE_KEYS)[PermissionMode]["short"]; Icon: Icon }> = {
  config: { ...MODE_KEYS.config, Icon: SlidersHorizontalIcon },
  default: { ...MODE_KEYS.default, Icon: ShieldIcon },
  acceptEdits: { ...MODE_KEYS.acceptEdits, Icon: FilePenIcon },
  plan: { ...MODE_KEYS.plan, Icon: ListTodoIcon },
  bypassPermissions: { ...MODE_KEYS.bypassPermissions, Icon: ShieldAlertIcon },
  auto: { ...MODE_KEYS.auto, Icon: ShieldCheckIcon },
  dontAsk: { ...MODE_KEYS.dontAsk, Icon: ShieldBanIcon },
};
