<script lang="ts">
  // What Always allow did, in place of both header buttons.
  import { t } from "@/lib/runes/i18n.svelte";

  let { scope }: { scope: "session" | "local" } = $props();
</script>

<button
  type="button"
  data-testid="always-allowed"
  disabled
  class="flex h-7 shrink-0 items-center rounded-md border px-2 text-xs font-medium text-foreground disabled:cursor-default disabled:opacity-50 max-md:min-h-11 pointer-coarse:min-h-11"
>
  {scope === "session" ? t("session.toolCard.alwaysAllowedSession") : t("session.toolCard.alwaysAllowedLocal")}
</button>
