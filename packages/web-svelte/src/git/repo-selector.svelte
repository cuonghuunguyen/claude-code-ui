<script lang="ts">
  // Repository selector of the Changes toolbar and the Graph filter row (docs/spec.md "Repository selector"): a button with the selected repository, opening a tree of
  // every repository of the project (own > submodules > nested). A popover on wide screens, a full-width bottom sheet below md.
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import type { GitRepo, GitReposResult } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { baseName } from "@web/paths.ts";
  import { Dialog, DialogBackdrop, DialogPopup, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
  import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";
  import RepoIcon from "./repo-selector-repo-icon.svelte";
  import RepoTree from "./repo-selector-repo-tree.svelte";

  /**
   * `selected`: the resolved repository (undefined while none is usable). `submoduleLimit`: the daemon's per-repository submodule limit, for the truncation note.
   * `class`: extra classes of the trigger on wide screens (below md it is always `h-11 w-full`).
   */
  interface Props {
    list: GitRepo[];
    truncated?: GitReposResult["truncated"];
    selected?: GitRepo;
    onSelect: (rel: string) => void;
    submoduleLimit?: number;
    class?: string;
  }

  let { list, truncated, selected, onSelect, submoduleLimit = 10, class: className }: Props = $props();

  const narrow = narrowRune();
  let open = $state(false);
  let triggerEl = $state<HTMLElement | null>(null);
  const name = $derived(selected ? baseName(selected.path) : t("sidebar.repo.none"));
  const trigger = $derived(
    cn(
      "flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-transparent px-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent",
      narrow.current ? "h-11 w-full" : cn("h-7 max-w-56 shrink-0", className),
    ),
  );
  const label = $derived(selected?.branch ? t("sidebar.repo.labelBranch", { name, branch: selected.branch }) : t("sidebar.repo.label", { name }));
</script>

{#snippet inner()}
  <RepoIcon kind={selected?.kind ?? "main"} class="text-muted-foreground" />
  <span class="truncate">{name}</span>
  {#if selected?.branch}<span class="min-w-0 truncate font-mono text-muted-foreground text-xs">{selected.branch}</span>{/if}
  <ChevronDownIcon class="ml-auto size-4 shrink-0 text-faint" aria-hidden="true" />
{/snippet}

{#snippet content()}
  <RepoTree {list} {truncated} {selected} {onSelect} limit={submoduleLimit} close={() => (open = false)} />
{/snippet}

{#if narrow.current}
  <Dialog bind:open>
    <DialogTrigger>
      {#snippet child({ props })}
        <button {...props} bind:this={triggerEl} class={trigger} aria-label={label} aria-haspopup="tree" data-testid="repo-selector">{@render inner()}</button>
      {/snippet}
    </DialogTrigger>
    <DialogPortal>
      <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
      <DialogPopup
        finalFocus={() => triggerEl}
        aria-modal="true"
        class="fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col rounded-t-xl bg-popover pb-[env(safe-area-inset-bottom)] text-popover-foreground shadow-floating ring-[0.5px] ring-foreground/15 outline-none"
        data-testid="repo-sheet"
      >
        <DialogTitle class="px-4 py-3 font-medium text-[15px]">{t("sidebar.repo.repositories")}</DialogTitle>
        {#if open}{@render content()}{/if}
      </DialogPopup>
    </DialogPortal>
  </Dialog>
{:else}
  <Popover bind:open>
    <PopoverTrigger>
      {#snippet child({ props })}
        <button {...props} bind:this={triggerEl} class={trigger} aria-label={label} aria-haspopup="tree" data-testid="repo-selector">{@render inner()}</button>
      {/snippet}
    </PopoverTrigger>
    <PopoverContent
      side="bottom"
      align="start"
      sideOffset={6}
      positionerClass="z-50"
      initialFocus={false}
      finalFocus={() => triggerEl}
      class="flex max-h-[min(60vh,420px)] w-80 max-w-[calc(100vw-32px)] origin-(--transform-origin) flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
      data-testid="repo-popup"
    >
      {#if open}{@render content()}{/if}
    </PopoverContent>
  </Popover>
{/if}
