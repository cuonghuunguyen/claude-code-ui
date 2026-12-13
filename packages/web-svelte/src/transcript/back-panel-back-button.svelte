<script lang="ts">
  import BookmarkCheckIcon from "@lucide/svelte/icons/bookmark-check";
  import BookmarkIcon from "@lucide/svelte/icons/bookmark";
  import { RING } from "@web/ring.ts";
  import { MessageAction } from "@/components/ai-elements/message";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    partId: string;
    marked: boolean;
    onMark: () => void;
    onGo: () => void;
  }

  /** The "I'll be back" button of a reply's action row. Marked: a plain button that goes to the panel (never a toggle: Done is only in the panel). */
  let { partId, marked, onMark, onGo }: Props = $props();
  const text = $derived(t(marked ? "app.back.marked" : "app.back.mark"));
</script>

<MessageAction data-back-button={partId} class="max-md:size-11 max-md:ml-1 {RING}" title={text} label={text} onclick={marked ? onGo : onMark}>
  {#if marked}
    <BookmarkCheckIcon class="text-foreground" />
  {:else}
    <BookmarkIcon />
  {/if}
</MessageAction>
