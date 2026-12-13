<script lang="ts">
  // The actions of one branch `gitRef` (full name), the same in the commit list's chip menu and the branch popup's submenu.
  // What can never work is absent (the current branch has no Checkout, Merge or Rebase); a temporary block is disabled with its reason.
  import { name as nameOf, note, type Kind } from "@web/git-branch-model.ts";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client, MenuItem, MenuSep } from "./git-branch-menu.types";
  import type { BranchActionsHost } from "./git-branch-menu.types";
  import { branchInfo } from "./git-branch-menu-info.svelte";

  let { client, cwd, exact = false, gitRef, host, Item, Sep }: { client: Client; cwd: string; exact?: boolean; gitRef: string; host: BranchActionsHost; Item: MenuItem; Sep: MenuSep } = $props();

  const loaded = branchInfo(() => client, () => cwd, () => exact, () => gitRef);
  const info = $derived(loaded.info);
  const busy = $derived(host.busy);
  const remote = $derived(gitRef.startsWith("refs/remotes/"));
  const x = $derived(nameOf(gitRef));
  const cur = $derived(info?.headRef ? nameOf(info.headRef) : "HEAD");
  const here = $derived(info?.checkedOut === "here");
  const noteText = $derived(info ? note(info, t) : undefined);
  const ROW = "h-auto min-h-8 flex-col items-start justify-center py-1 max-md:min-h-11";
</script>

{#snippet row(kind: Kind, label: string, argv: string[] | undefined, why: string | undefined, id: string, danger = false)}
  <Item class={cn(ROW, danger && "text-destructive")} disabled={busy || !argv} onclick={() => host.pick(kind, info!)} title={!argv ? why : undefined} data-testid={id}>
    {#snippet children()}
      <span>{label}</span>
      {#if !argv && why}<span class="text-muted-foreground text-xs">{why}</span>{/if}
    {/snippet}
  </Item>
{/snippet}

<div role="group" aria-label={x}>
  <div class="px-2 pt-1 text-muted-foreground text-xs" data-testid="branch-menu-head">
    <div class="truncate font-medium">{x}</div>
    {#if noteText}<div>{noteText}</div>{/if}
  </div>
  {#if remote}
    <Item class="max-md:min-h-11" disabled={busy} onclick={() => host.checkout(gitRef)} data-testid="branch-checkout-remote">
      {#snippet children()}{t("sidebar.git.checkoutRemote")}{/snippet}
    </Item>
  {/if}
  {#if !remote && !info}
    <Item disabled>
      {#snippet children()}{loaded.error ?? t("sidebar.git.loading")}{/snippet}
    </Item>
  {/if}
  {#if info}
    {#if !here}
      <Item class="max-md:min-h-11" disabled={busy} onclick={() => host.checkout(gitRef)} data-testid="branch-checkout">
        {#snippet children()}{t("sidebar.git.checkout")}{/snippet}
      </Item>
    {/if}
    {@render row("push", t("sidebar.git.push"), info.push, info.why?.push, "branch-push")}
    {@render row("force", t("sidebar.git.forcePushMenu"), info.forcePush, info.why?.forcePush, "branch-force-push", true)}
    {@render row("pull", t("sidebar.git.pull"), info.pull, info.why?.pull, "branch-pull")}
    {#if !here}
      <Sep />
      {@render row("merge", t("sidebar.git.mergeMenu", { current: cur }), info.merge, info.why?.merge, "branch-merge")}
      {@render row("rebase", t("sidebar.git.rebaseMenu", { current: cur, branch: x }), info.rebase, info.why?.rebase, "branch-rebase")}
    {/if}
  {/if}
  <Sep />
  <Item class="max-md:min-h-11" disabled={busy} onclick={() => host.newBranch(gitRef, x)} data-testid="branch-new">
    {#snippet children()}{t("sidebar.git.newBranchFrom", { from: x })}{/snippet}
  </Item>
</div>
