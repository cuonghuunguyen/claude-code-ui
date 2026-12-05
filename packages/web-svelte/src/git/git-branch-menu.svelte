<script lang="ts">
  // Context menu of the Graph tab (docs/spec.md "Layout"): right click, long press or Shift+F10 on a branch chip offers that branch's actions
  // (shared with the branch popup), on a row the commit's actions; each destructive one behind a dialog that shows the exact git command.
  // `children`: the element that gets the context menu (the commit list or the details refs), given its trigger `props`:
  // `{#snippet children({ props })}<div {...props}>…</div>{/snippet}`. A press on a branch chip opens that branch's actions (the popup's submenu);
  // a press on a row (or a tag or HEAD chip) opens the commit's actions. Keyboard (Shift+F10): the selected row's commit.
  import { short7, targetOf, type Target } from "@web/git-branch-model.ts";
  import { cn } from "@web/lib/utils";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client, OnRun } from "./git-branch-menu.types";
  import BranchActions from "./git-branch-menu-branch-actions.svelte";
  import BranchDialogs from "./git-branch-menu-dialogs.svelte";
  import { branchHost } from "./git-branch-menu-host.svelte";
  import CtxItem from "./git-branch-menu-ctx-item.svelte";
  import CtxSep from "./git-branch-menu-ctx-sep.svelte";
  import CommitItems from "./git-commit-menu.svelte";
  import { MAX_TAG_ITEMS } from "./git-tag.svelte";
  import TagItems from "./git-tag-tag-items.svelte";


  type Props = {
    client: Client;
    cwd: string;
    exact?: boolean;
    repoName?: string;
    busy: boolean;
    onRun: OnRun;
    /** Compare with Local and Compare Before with Local of a commit (`base`: the commit or its first parent); absent: no such items. */
    onCompare?: (hash: string, base: string, before: boolean) => void;
    /** The keyboard's commit (the selected row). */
    hash?: () => string | undefined;
    /** The refs of a commit that are tags (`refs/tags/x`): its Remove Tag items. */
    tagsOf?: (hash: string) => string[];
    children: ChildSnippet;
  };
  let { client, cwd, exact = false, repoName, busy, onRun, onCompare, hash, tagsOf, children }: Props = $props();

  const host = branchHost(() => ({ client, cwd, exact, repoName, busy, onRun }));
  let target = $state.raw<Target>({});
  // What a press (mouse, pen or touch) landed on, kept until the menu closes. A long press on touch opens the menu from
  // `touchstart` + a timer and fires no `contextmenu` event, so the target cannot be taken from that event only.
  let pressed: Target | undefined;
  let loaded = false;
  // A press on no chip and no row (empty list space) is a press with no target: not the selected row.
  const press = (e: Event) => void (pressed = (({ ref, tag, hash }) => ({ ref, tag, hash: hash ?? "" }))(targetOf(e.target as Element)));
  const key = () => void (pressed = undefined);
  const load = (x: Target) => ((loaded = true), (target = x));
  // The `contextmenu` event (right click, Shift+F10) knows its target best: chip, row, else the press, else the keyboard's selection.
  const open = (e: MouseEvent) => {
    const x = targetOf(e.target as Element);
    load(x.ref || x.tag || x.hash ? x : (pressed ?? { hash: hash?.() }));
  };
  const onOpenChange = (o: boolean) => {
    if (o && !loaded) load(pressed ?? { hash: hash?.() });
    if (!o) {
      loaded = false;
      pressed = undefined;
    }
  };
  const commit = $derived(target.hash || undefined);
  const tags = $derived((commit ? (tagsOf?.(commit) ?? []).filter((r) => r.startsWith("refs/tags/")) : []).slice(0, MAX_TAG_ITEMS));
  const tagName = (r: string) => r.replace(/^refs\/tags\//, "");
</script>

<ContextMenu {onOpenChange}>
  <ContextMenuTrigger>
    {#snippet child({ props })}
      {@render children({ props: { ...props, oncontextmenucapture: open, onpointerdowncapture: press, ontouchstartcapture: press, onkeydowncapture: key } })}
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent positionerClass="z-50" side="right" align="start" sideOffset={2} alignOffset={-5} collisionPadding={5} class={cn(POPUP, "max-w-[calc(100vw-1rem)]")} data-testid="branch-menu">
    {#if target.ref}
      {#key target.ref}
        <BranchActions {client} {cwd} {exact} gitRef={target.ref} {host} Item={CtxItem} Sep={CtxSep} />
      {/key}
    {:else if commit || target.tag}
      {#if target.tag}
        <TagItems name={tagName(target.tag)} {busy} onRemove={() => host.removeTag(tagName(target.tag!))} Item={CtxItem} Sep={CtxSep} />
      {/if}
      {#if commit}
        {#key commit}
          <CommitItems {client} {cwd} {exact} {repoName} hash={commit} {busy} {onRun} onReset={host.reset} onReword={host.reword} {onCompare} />
        {/key}
        <CtxSep />
        <CtxItem class="max-md:min-h-11" disabled={busy} onclick={() => host.newBranch(commit, short7(commit))} data-testid="branch-new">
          {t("sidebar.git.newBranch")}
        </CtxItem>
        <CtxItem class="max-md:min-h-11" disabled={busy} onclick={() => host.newTag(commit)} data-testid="tag-new">
          {t("sidebar.git.tagNew")}
        </CtxItem>
        {#each tags as r (r)}
          {@const n = tagName(r)}
          <CtxItem class="max-md:min-h-11" disabled={busy} onclick={() => host.removeTag(n)} data-testid={`tag-remove-${n}`}>
            {t("sidebar.git.tagRemoveNamed", { name: n })}
          </CtxItem>
        {/each}
      {/if}
    {:else}
      <ContextMenuItem class={ITEM} disabled data-testid="branch-none">
        {t("sidebar.git.noLocal")}
      </ContextMenuItem>
    {/if}
  </ContextMenuContent>
</ContextMenu>
<BranchDialogs {host} />
