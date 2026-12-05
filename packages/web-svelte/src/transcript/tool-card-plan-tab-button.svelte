<script lang="ts">
  // "Open in tab" of the plan card (GH-395): same reveal rules as OpenButton.
  import PanelsTopLeft from "@lucide/svelte/icons/panels-top-left";
  import { OPEN_CLASS } from "@web/tool-card-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { onOpen }: { onOpen: () => void } = $props();
</script>

<button type="button" aria-label={t("session.permission.openPlanTab")} title={t("session.permission.openTab")} data-testid="plan-open-tab" onclick={onOpen} class={OPEN_CLASS}>
  <PanelsTopLeft aria-hidden="true" class="size-4" />
</button>
