<script lang="ts">
  // "Daemon runs older code" notice: persistent until dismissed (per page load).
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { TOAST_CARD } from "@/components/app/toast.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    note: string;
    onDismiss: () => void;
  }

  let { note, onDismiss }: Props = $props();
</script>

<div role="status" data-testid="stale-toast" class="{TOAST_CARD} flex items-start gap-2.5">
  <TriangleAlertIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
    <p class="truncate text-[13px] leading-5 font-medium">{t("app.stale.title")}</p>
    <p class="text-[13px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{note}</p>
    <div class="mt-2 flex flex-wrap gap-4">
      <button
        type="button"
        onclick={onDismiss}
        class="cursor-pointer rounded-sm text-[13px] leading-5 font-medium text-foreground outline-none hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:min-h-11"
      >
        {t("app.toast.dismiss")}
      </button>
    </div>
  </div>
</div>
