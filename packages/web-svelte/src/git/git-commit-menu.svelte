<script lang="ts">
  // Commit section of the Graph's context menu (docs/spec.md "Layout", Graph tab; GH-562): Copy Revision Number, Undo Commit, Revert Commit, Cherry-Pick and
  // Reset Current Branch to Here for the row under the pointer. The daemon computes what is possible and the exact git command (`git.commitMenu`).
  // The commit actions of `hash`: Copy Revision Number, Cherry-Pick, Compare with Local, Compare Before with Local, then Reset (red), Revert, Undo (HEAD's commit only) and Edit Commit Message.
  import type { GitCommitMenu } from "@claude-ui/protocol";
  import type { OpReply } from "@web/git-remote-ops.ts";
  import { ofRepo, short7 } from "@web/git-branch-model.ts";
  import { cn } from "@web/lib/utils";
  import { ITEM } from "@web/session-action.ts";
  import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client, Done, OnRun } from "./git-branch-menu.types";
  import { commitMenu } from "./git-commit-menu-state.svelte";

  type Props = {
    client: Client;
    cwd: string;
    exact?: boolean;
    repoName?: string;
    hash: string;
    busy: boolean;
    onRun: OnRun;
    onReset: (m: GitCommitMenu) => void;
    onReword: (m: GitCommitMenu) => void;
    /** `base`: the commit or its first parent; absent: no Compare items. */
    onCompare?: (hash: string, base: string, before: boolean) => void;
  };
  let { client, cwd, exact = false, repoName, hash, busy, onRun, onReset, onReword, onCompare }: Props = $props();

  const loaded = commitMenu(() => client, () => cwd, () => exact, () => hash, () => false);
  const menu = $derived(loaded.menu);
  const of = (text: string) => ofRepo(text, repoName);
  const s = $derived(short7(hash));
  // The op starts after the click handler returns: it sets `busy`, which disables the item, and bits-ui skips closing the menu for an item that is disabled by then.
  const go = (type: "git.undoCommit" | "git.revert" | "git.cherryPick", argv: string[], done: Done, running: string) => {
    const req = { type, cwd, ...(exact && { exact: true as const }), hash, headRef: menu!.headRef ?? "", headHash: menu!.headHash ?? "", argv };
    queueMicrotask(() => onRun(req, done, running));
  };
  const stop = (stopped: string, ok: string) => (r: OpReply) => of(r.written?.operation ? stopped : ok);
  const ROW = "h-auto min-h-8 flex-col items-start justify-center py-1 max-md:min-h-11";
  const copy = () => void navigator.clipboard?.writeText(hash).catch(() => {});
</script>

{#snippet row(label: string, argv: string[] | undefined, why: string | undefined, id: string, pick: () => void, danger = false)}
  <ContextMenuItem class={cn(ITEM, ROW, danger && "text-destructive")} disabled={busy || !argv} onclick={() => !busy && argv && pick()} title={!argv ? why : undefined} data-testid={id}>
    <span>{label}</span>
    {#if !argv && why}<span class="text-muted-foreground text-xs">{why}</span>{/if}
  </ContextMenuItem>
{/snippet}
<!-- An item with no daemon request behind it: `off` disables it and shows `why`. -->
{#snippet item(label: string, id: string, off: boolean, why: string | undefined, pick: () => void)}
  <ContextMenuItem class={cn(ITEM, ROW)} disabled={busy || off} onclick={() => !busy && !off && pick()} title={off ? why : undefined} data-testid={id}>
    <span>{label}</span>
    {#if off && why}<span class="text-muted-foreground text-xs">{why}</span>{/if}
  </ContextMenuItem>
{/snippet}

<div role="group" aria-label={t("sidebar.git.commitHead", { hash: s })}>
  <div class="px-2 pt-1 font-medium text-muted-foreground text-xs" data-testid="commit-menu-head">
    {t("sidebar.git.commitHead", { hash: s })}
  </div>
  <!-- navigator.clipboard is undefined on a non-secure origin (http://<LAN IP>): the item does nothing there, like other Copy items. -->
  <ContextMenuItem class={cn(ITEM, "max-md:min-h-11")} disabled={busy} onclick={copy} data-testid="commit-copy-hash">
    {t("sidebar.git.commitCopyHash")}
  </ContextMenuItem>
  {#if !menu}
    <ContextMenuItem class={ITEM} disabled>
      {loaded.error ?? t("sidebar.git.loading")}
    </ContextMenuItem>
  {:else}
    {@render row(t("sidebar.git.commitCherryPick"), menu.cherryPick, menu.why?.cherryPick, "commit-cherry-pick", () => go("git.cherryPick", menu.cherryPick!, stop(t("sidebar.git.commitPickStopped", { hash: s }), t("sidebar.git.commitPicked", { hash: s })), of(t("sidebar.git.commitPicking", { hash: s }))))}
    <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
    {#if onCompare}
      {@render item(t("sidebar.git.commitCompare"), "commit-compare", false, undefined, () => onCompare(hash, hash, false))}
      {@render item(t("sidebar.git.commitCompareBefore"), "commit-compare-before", !menu.parent, t("sidebar.git.commitCompareRoot"), () => onCompare(hash, menu.parent!, true))}
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
    {/if}
    {@render row(t("sidebar.git.commitReset"), menu.reset?.mixed, menu.why?.reset, "commit-reset", () => onReset(menu), true)}
    {@render row(t("sidebar.git.commitRevert"), menu.revert, menu.why?.revert, "commit-revert", () => go("git.revert", menu.revert!, stop(t("sidebar.git.commitRevertStopped", { hash: s }), t("sidebar.git.commitReverted", { hash: s })), of(t("sidebar.git.commitReverting", { hash: s }))))}
    {#if menu.headHash === hash}
      {@render row(t("sidebar.git.commitUndo"), menu.undo, menu.why?.undo, "commit-undo", () => go("git.undoCommit", menu.undo!, of(t("sidebar.git.commitUndid", { hash: s })), of(t("sidebar.git.commitUndoing", { hash: s }))))}
    {/if}
    {@render row(t("sidebar.git.commitReword"), menu.reword ? [] : undefined, menu.why?.reword, "commit-reword", () => onReword(menu))}
  {/if}
</div>
