<script lang="ts">
  // A claude.ai artifact link opening in a new tab; any other URL is plain text (a result is not trusted).
  import { isClaudeUrl } from "@web/tools.ts";
  import { LINK } from "@web/tool-card-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { url }: { url: string } = $props();
</script>

{#if !isClaudeUrl(url)}
  <span class="break-all font-mono text-xs">{url}</span>
{:else}
  <a href={url} target="_blank" rel="noopener noreferrer" title={t("session.toolCard.opensNewTab", { url })} class={LINK}>
    {url}
  </a>
{/if}
