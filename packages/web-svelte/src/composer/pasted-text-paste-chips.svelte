<script lang="ts">
  // One chip per token present in `text`, in text order.
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import UnfoldVerticalIcon from "@lucide/svelte/icons/unfold-vertical";
  import XIcon from "@lucide/svelte/icons/x";
  import { type Pastes, pasteRefs } from "@web/pasted-text.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import PasteViewer from "./pasted-text-paste-viewer.svelte";
  import { BTN, lines } from "./pasted-text-shared.ts";

  let { text, pastes, onRemove, onExpand }: { text: string; pastes: Pastes; onRemove: (id: number) => void; onExpand: (id: number) => void } = $props();
  const ids = $derived(
    pasteRefs(text)
      .map((r) => r.id)
      .filter((id, i, all) => pastes[id] !== undefined && all.indexOf(id) === i),
  );
</script>

{#if ids.length}
  <div class="flex flex-wrap items-center gap-1" data-testid="paste-chips">
    {#each ids as id (id)}
      <div data-testid="paste-chip" class="flex min-w-0 items-center gap-1 rounded-md bg-secondary pl-2 text-xs">
        <FileTextIcon class="size-3.5 shrink-0 text-muted-foreground" />
        <span class="truncate">{`${t("session.pasted.title", { id })}${lines(pastes[id]!)}`}</span>
        <PasteViewer {id} body={pastes[id]!} />
        <button type="button" aria-label={t("session.pasted.expand", { id })} class={BTN} onclick={() => onExpand(id)}>
          <UnfoldVerticalIcon />
        </button>
        <button type="button" aria-label={t("session.pasted.remove", { id })} class={BTN} onclick={() => onRemove(id)}>
          <XIcon />
        </button>
      </div>
    {/each}
  </div>
{/if}
