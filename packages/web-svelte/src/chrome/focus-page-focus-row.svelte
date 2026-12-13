<script lang="ts">
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import Crosshair from "@lucide/svelte/icons/crosshair";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    count: number;
    active: boolean;
    onOpen: () => void;
  }

  /** The sidebar's Focus entry above Projects, with how many sessions wait. */
  let { count, active, onOpen }: Props = $props();
</script>

<button
  type="button"
  aria-current={active || undefined}
  class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 {active ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}"
  onclick={onOpen}
  data-testid="focus-row-sidebar"
  data-command="focus.open"
>
  <Crosshair class="size-4 shrink-0" aria-hidden="true" />
  <span class="min-w-0 flex-1 truncate font-medium">{t("app.focusPage.title")}</span>
  {#if count > 0}
    <span class="flex items-center gap-1 rounded-full bg-warning px-1.5 text-background text-xs tabular-nums leading-5" data-testid="focus-count">
      <CircleAlert class="size-3" aria-hidden="true" />
      {t("app.focusPage.sidebarWaiting", { count })}
    </span>
  {/if}
</button>
