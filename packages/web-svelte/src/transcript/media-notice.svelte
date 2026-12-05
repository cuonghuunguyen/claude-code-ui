<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";

  /** A box of fixed size, so the layout does not jump when the image arrives: "Loading image", or the failure notice with Retry. What an image a snapshot or page left out shows while it loads and when the load failed (GH-274). */
  interface Props {
    failed: boolean;
    retry: () => void;
    label: string;
    class: string;
  }
  let { failed, retry, label, class: className }: Props = $props();
</script>

<div
  data-testid="media-placeholder"
  role="group"
  aria-busy={!failed}
  aria-label={label}
  class={cn("flex flex-col items-center justify-center gap-2 rounded-md border bg-muted p-2 text-center text-muted-foreground text-xs", className)}
>
  {#if failed}
    <span role="alert">{t("files.media.failed")}</span>
    <button
      type="button"
      aria-label={t("files.media.retryLoading", { label })}
      onclick={retry}
      class="min-h-11 rounded-md border bg-background px-3 text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:min-h-7"
    >
      {t("files.retry")}
    </button>
  {:else}
    <span>{t("files.media.loading")}</span>
  {/if}
</div>
