<script lang="ts">
  import PlugIcon from "@lucide/svelte/icons/plug";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Button } from "@/components/ui/button";

  /** The picker footer: why the list failed (with Retry), and for an Engine with providers the way to connect one, which closes the picker. */
  interface Props {
    error?: string;
    onRetry: () => void;
    onConnect?: () => void;
    close: () => void;
  }

  let { error, onRetry, onConnect, close }: Props = $props();
  const row = "h-7 w-full cursor-pointer justify-start gap-2 rounded-sm px-3 text-sm font-normal text-muted-foreground pointer-coarse:h-11";
</script>

<div class="flex flex-col">
  {#if error !== undefined}
    <div class="flex items-center gap-2 px-3 py-1">
      <p role="alert" class="min-w-0 flex-1 text-xs text-destructive">{t("app.toolbar.modelsFailed", { message: error })}</p>
      <Button type="button" variant="ghost" size="sm" data-testid="models-retry" class="h-7 shrink-0 pointer-coarse:h-11" onclick={onRetry}>
        {t("app.toolbar.modelsRetry")}
      </Button>
    </div>
  {/if}
  {#if onConnect}
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-testid="models-connect"
      class={row}
      onclick={() => {
        close();
        onConnect();
      }}
    >
      <PlugIcon aria-hidden="true" class="size-4" />
      {t("app.toolbar.modelsConnect")}
    </Button>
  {/if}
</div>
