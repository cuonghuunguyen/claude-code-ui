<script lang="ts">
  // Create worktree modal (GH-447, docs/spec.md "Worktrees"): a new worktree's branch from a Jira Ticket, an existing Branch or a free Name.
  // The daemon creates it (`worktree.create`); errors (a taken folder or branch: `exists`) show here and the modal stays open.
  import type { WorktreeCreateResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import Body from "./create-worktree-dialog-body.svelte";

  type Props = {
    /** The project whose repository gets the worktree; the modal shows while set. */
    project?: string;
    /** Side id of the project (default `local`): its Jira overrides are keyed by it. */
    side?: string;
    /** Title of that Side, set when several Sides exist: the footer names it after the project. */
    sideLabel?: string;
    request: <T>(m: Request) => Promise<T>;
    onClose: () => void;
    /** The worktree is ready: the app opens a new session tab in it. */
    onCreated: (project: string, r: WorktreeCreateResult) => void;
    /** Ticket tab without Jira: opens Settings › Jira, or with `own` (this project sets its own Jira URL) the project's settings. */
    onJiraSettings: (own: boolean) => void;
  };
  let { project, side, sideLabel, request, onClose, onCreated, onJiraSettings }: Props = $props();
</script>

{#if project !== undefined}
  {#key project}
    <Body {project} {side} {sideLabel} {request} {onClose} {onCreated} {onJiraSettings} />
  {/key}
{/if}
