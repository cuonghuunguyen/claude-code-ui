<script lang="ts">
  // GH-1287: sessions whose turn a daemon restart ended; persistent until dismissed (per page load). Resume sends "continue".
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { TOAST_CARD } from "@/components/app/toast.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    items: { id: string; title: string; where?: string }[];
    onResume: (id: string) => void;
    onOpen: (id: string) => void;
    onDismiss: () => void;
  }

  let { items, onResume, onOpen, onDismiss }: Props = $props();
  const btn = "cursor-pointer rounded-sm text-[13px] leading-5 font-medium text-foreground outline-none hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:min-h-11 pointer-coarse:min-w-11";
</script>

<div role="status" data-testid="interrupted-toast" class="{TOAST_CARD} flex items-start gap-2.5">
  <TriangleAlertIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-warning" />
  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
    <p class="truncate text-[13px] leading-5 font-medium">{t("app.interrupted.title")}</p>
    <p class="text-[13px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{t("app.interrupted.body", { count: items.length })}</p>
    <ul class="mt-1 flex max-h-60 flex-col overflow-y-auto">
      {#each items as item (item.id)}
        <li data-testid="interrupted-row" class="flex items-center gap-2">
          <button type="button" onclick={() => onOpen(item.id)} class="{btn} min-w-0 flex-1 truncate text-left font-normal">
            {item.title}{#if item.where}<span class="text-muted-foreground"> · {item.where}</span>{/if}
          </button>
          <button type="button" onclick={() => onResume(item.id)} data-testid="interrupted-row-resume" class="{btn} shrink-0">{t("app.interrupted.resume")}</button>
        </li>
      {/each}
    </ul>
    <div class="mt-2 flex flex-wrap gap-4">
      <button type="button" onclick={onDismiss} data-testid="interrupted-toast-dismiss" class={btn}>{t("app.toast.dismiss")}</button>
    </div>
  </div>
</div>
