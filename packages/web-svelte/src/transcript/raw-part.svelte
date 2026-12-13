<script lang="ts">
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import { Button } from "@/components/ui/button";
  import { ClaudeLoginContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The SDK messages the timeline has no card for: an error string as a warning row, anything else as its type. */
  interface Props {
    message: unknown;
  }

  let { message }: Props = $props();
  const openLogin = ClaudeLoginContext.get();
  const fields = $derived((message ?? {}) as { type?: unknown; subtype?: unknown; error?: unknown });
  const error = $derived(fields.error);
</script>

{#if typeof error === "string"}
  <div class="flex flex-wrap items-start gap-1.5 text-warning text-xs" data-testid="raw-part">
    <TriangleAlert role="img" aria-label={t("app.timeline.warning")} class="mt-px size-3.5 shrink-0" />
    <span class="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{error}</span>
    {#if openLogin && (error === "authentication_failed" || fields.type === "auth_status")}
      <Button type="button" size="sm" variant="outline" data-testid="claude-login" class="max-md:min-h-11 pointer-coarse:min-h-11" onclick={openLogin}>
        {t("app.login.action")}
      </Button>
    {/if}
  </div>
{:else}
  <div class="text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="raw-part">
    {[fields.type, fields.subtype].filter((v) => typeof v === "string").join("/") || t("app.timeline.sdkMessage")}
  </div>
{/if}
