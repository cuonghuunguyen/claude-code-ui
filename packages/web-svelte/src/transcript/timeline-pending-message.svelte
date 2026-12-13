<script lang="ts">
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import type { Part } from "@claude-ui/protocol";
  import type { Pending } from "@web/optimistic.ts";
  import { stripPasted } from "@web/pasted-text.ts";
  import { splitUploads } from "@web/mentions.ts";
  import type { SessionView } from "@web/store.ts";
  import { MessageAction } from "@/components/ai-elements/message";
  import { t } from "@/lib/runes/i18n.svelte";
  import CopyAction from "./timeline-copy-action.svelte";
  import UserMessage from "./timeline-user-message.svelte";
  import QuoteAction from "./quote-button-quote-action.svelte";

  let { p, view, index }: { p: Pending; view: SessionView; index: number } = $props();
  const part = $derived<Extract<Part, { type: "user_text" }>>({ type: "user_text", id: p.key, text: p.text, images: p.images });
</script>

<!-- Optimistic prompt (GH-133): the bubble of a sent prompt until its user_text arrives; same box as the real one. -->
<UserMessage {part} {view} {index} pending {actions} />

{#snippet actions()}
  <CopyAction text={stripPasted(p.text)} />
  <QuoteAction text={splitUploads(stripPasted(p.text)).text} />
  <MessageAction class="pointer-coarse:size-11" title={t("app.prompt.rewind")} label={t("app.prompt.rewindLabel")} disabled>
    <RotateCcwIcon />
  </MessageAction>
{/snippet}
