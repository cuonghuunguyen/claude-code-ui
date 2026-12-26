<script lang="ts">
  import type { Workspace, Worktree } from "@claude-ui/protocol";
  import { Dialog } from "@/components/ui/dialog";
  import Body from "./workspace-dialog-body.svelte";

  type Props = {
    open: boolean;
    /** Edited; none = a new one. */
    workspace?: Workspace;
    list: Workspace[];
    /** One row each. */
    projects: string[];
    worktrees?: Record<string, Worktree[]>;
    /** Ticked in a new workspace. */
    preticked: string[];
    sideOf?: (cwd: string) => string | undefined;
    /** Rejects with the daemon's message, shown in the dialog. */
    onSave: (w: Workspace) => Promise<void>;
    onDelete?: () => void;
    onClose: () => void;
    finalFocus?: () => HTMLElement | boolean | null;
  };
  let { open, ...rest }: Props = $props();
</script>

<Dialog bind:open={() => open, (o) => !o && rest.onClose()}>
  {#if open}
    <Body {...rest} />
  {/if}
</Dialog>
