<script lang="ts">
  // The Discuss button of a reply's action row (docs/spec.md "Discussion mode"). Kept apart from the panel: the panel and the rest of the Discussion UI load lazily.
  import MessageSquareDotIcon from "@lucide/svelte/icons/message-square-dot";
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import { RING } from "@web/ring.ts";
  import { MessageAction } from "@/components/ai-elements/message";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    partId: string;
    points: number;
    onStart: () => void;
    onGo: () => void;
  }

  /** The Discuss button of a reply's action row. With a Discussion on this reply it only goes to the panel (End and Cancel are in the banner and the panel). */
  let { partId, points, onStart, onGo }: Props = $props();
  const text = $derived(points ? t("app.discussion.goPanel") : t("app.discussion.discuss"));
</script>

<MessageAction data-discuss-button={partId} class="max-md:size-11 max-md:ml-1 {RING}" title={text} label={text} onclick={points ? onGo : onStart}>
  {#if points}
    <MessageSquareDotIcon class="text-foreground" />
  {:else}
    <MessagesSquareIcon />
  {/if}
</MessageAction>
