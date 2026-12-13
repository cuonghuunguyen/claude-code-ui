<script lang="ts">
  // React `host.dialogs`: the dialogs of the branch actions, rendered once by the menu or the popup that owns the host.
  import { t } from "@/lib/runes/i18n.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import type { BranchHost } from "./git-branch-menu-host.svelte";
  import BranchDialog from "./git-branch-menu-branch-dialog.svelte";
  import NewBranchDialog from "./git-branch-menu-new-branch-dialog.svelte";
  import ResetDialog from "./git-commit-menu-reset-dialog.svelte";
  import RewordDialog from "./git-reword.svelte";
  import NewTagDialog from "./git-tag.svelte";
  import RemoveTagDialog from "./git-tag-remove-tag-dialog.svelte";

  let { host }: { host: BranchHost } = $props();
  const p = $derived(host.props);
</script>

{#if host.fresh}
  <NewBranchDialog from={host.fresh.label ?? ""} onCancel={() => (host.fresh = undefined)} onCreate={host.create} />
{/if}
<ConfirmDialog
  open={!!host.smart}
  title={t("sidebar.git.smartTitle")}
  description={t("sidebar.git.smartText", { target: host.smart?.target ?? "" })}
  confirm={t("sidebar.git.smartConfirm")}
  onConfirm={host.confirmSmart}
  onCancel={() => (host.smart = undefined)}
  testId="git-smart-checkout"
>
  {#snippet children()}
    <pre class="max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs" data-testid="git-smart-message">{host.smart?.message}</pre>
  {/snippet}
</ConfirmDialog>
{#if host.tagTarget}
  <NewTagDialog client={p.client} cwd={p.cwd} exact={p.exact} repoName={p.repoName} hash={host.tagTarget.hash} onRun={p.onRun} onClose={() => (host.tagTarget = undefined)} />
{/if}
{#if host.rewordTarget}
  <RewordDialog client={p.client} cwd={p.cwd} exact={p.exact} repoName={p.repoName} target={host.rewordTarget} onRun={p.onRun} onClose={() => (host.rewordTarget = undefined)} />
{/if}
{#if host.removeTagTarget}
  <RemoveTagDialog client={p.client} cwd={p.cwd} exact={p.exact} repoName={p.repoName} name={host.removeTagTarget.name} onRun={p.onRun} onClose={() => (host.removeTagTarget = undefined)} />
{/if}
<BranchDialog dialog={host.dialog} cwd={p.cwd} exact={p.exact} repoName={p.repoName} onRun={p.onRun} onClose={() => (host.dialog = undefined)} />
<ResetDialog client={p.client} cwd={p.cwd} exact={p.exact} repoName={p.repoName} target={host.resetTarget} onRun={p.onRun} onClose={() => (host.resetTarget = undefined)} />
