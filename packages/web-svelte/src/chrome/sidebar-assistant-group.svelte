<script lang="ts">
  // The pinned Assistant group: header like a project row (bot avatar, "Assistant"), "+" for a new session; no remove, rename or settings.
  // The sessions are rendered by the list (its `days` snippet) as `sessions`.
  import type { Snippet } from "svelte";
  import BotIcon from "@lucide/svelte/icons/bot";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import SquarePenIcon from "@lucide/svelte/icons/square-pen";
  import { cn } from "@web/lib/utils";
  import { assistantEntries } from "@web/sidebar-menus.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import IconButton from "./tabs-bar-icon-button.svelte";
  import RowContextMenu from "./sidebar-menus-row-context-menu.svelte";
  import { OVERLAY } from "./sidebar.ts";

  interface Props {
    cwd: string;
    open: boolean;
    onToggle: () => void;
    onNew: () => void;
    sessions: Snippet;
  }

  let { cwd, open, onToggle, onNew, sessions }: Props = $props();
</script>

<section data-testid="assistant-group" data-cwd={cwd}>
  <RowContextMenu testId="assistant-menu" entries={() => assistantEntries("assistant-menu-", onNew)}>
    {#snippet children({ props })}
      <h3 {...props} class="group/project relative">
        <button
          type="button"
          class="flex h-7 w-full items-center gap-2 rounded-md pr-8 pl-1.5 text-left text-muted-foreground text-sm outline-none transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none max-md:h-11 max-md:pr-14 pointer-coarse:pr-14"
          aria-expanded={open}
          onclick={onToggle}
          data-testid="group-toggle"
          data-part="group-toggle"
        >
          <span class="grid size-5 shrink-0 place-items-center rounded-md bg-primary/15 text-primary" aria-hidden="true"><BotIcon class="size-3.5" /></span>
          <span class="min-w-0 truncate font-medium">{t("assistant.name")}</span>
          <ChevronRightIcon class={cn("ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" />
        </button>
        <!-- Visible on hover or focus above md; always below md and on touch screens (no hover there). -->
        <span class={cn("absolute inset-y-0 right-0.5 flex items-center gap-0.5 opacity-100 transition-opacity group-focus-within/project:opacity-100 group-hover/project:opacity-100 motion-reduce:transition-none md:opacity-0 pointer-coarse:opacity-100", OVERLAY)}>
          <IconButton label={t("assistant.entry.newSession")} onClick={onNew} testId="assistant-new-session" class="size-6 max-md:size-11">
            <SquarePenIcon />
          </IconButton>
        </span>
      </h3>
    {/snippet}
  </RowContextMenu>
  {#if open}{@render sessions()}{/if}
</section>
