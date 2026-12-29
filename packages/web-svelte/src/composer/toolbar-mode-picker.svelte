<script lang="ts">
  import type { PermissionMode } from "@claude-ui/protocol";
  import { t } from "@/lib/runes/i18n.svelte";
  import Chooser from "./toolbar-chooser.svelte";
  import { MODE_LABEL } from "./toolbar-mode-label.ts";

  /** Permission mode chooser: in the prompt toolbar and in the tray of the permission and question panels (GH-145). */
  interface Props {
    mode: PermissionMode;
    modes: PermissionMode[];
    onMode: (mode: PermissionMode) => unknown;
    class?: string;
    disabled?: boolean;
    /** Shift+Tab cycles the mode only in the prompt textarea: the panels pass false. */
    shortcut?: boolean;
    /** False when Shift+Tab cycles agents instead (the Engine has agents): the name drops "(Shift+Tab)". */
    cycles?: boolean;
    /** `/permissions`: each new number opens the chooser. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  let { mode, modes, onMode, class: className = "shrink-0", disabled, shortcut = true, cycles = true, openSeq, returnFocus }: Props = $props();
  const all = $derived(modes.includes(mode) ? modes : [mode, ...modes]);
  const items = $derived(
    all.map((m) => ({
      value: m,
      label: t(MODE_LABEL[m].label),
      trigger: { short: t(MODE_LABEL[m].short), shortClass: "@2xl:hidden", long: t(MODE_LABEL[m].label), longClass: "hidden @2xl:inline" },
    })),
  );
</script>

<Chooser
  label={shortcut && cycles ? t("app.toolbar.permissionModeKey") : t("app.toolbar.permissionMode")}
  testId="mode-select"
  value={mode}
  onChange={onMode}
  icon={MODE_LABEL[mode].Icon}
  {items}
  class={className}
  {disabled}
  {openSeq}
  {returnFocus}
/>
