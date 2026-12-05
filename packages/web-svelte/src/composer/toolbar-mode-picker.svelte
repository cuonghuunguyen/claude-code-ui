<script lang="ts">
  import type { PermissionMode } from "@claude-ui/protocol";

  interface Props {
    mode: PermissionMode;
    modes: PermissionMode[];
    onMode: (mode: PermissionMode) => void;
    class?: string;
    /** Shift+Tab cycles the mode only in the prompt textarea: the panels pass false. */
    shortcut?: boolean;
    /** False when Shift+Tab cycles agents instead (the Engine has agents): the name drops "(Shift+Tab)". */
    cycles?: boolean;
  }

  let { mode, modes, onMode, class: className, shortcut, cycles }: Props = $props();
  void [mode, modes, onMode, className, shortcut, cycles];
</script>

<div data-stub="toolbar-mode-picker"></div>
