<script lang="ts">
  // Always allow (GH-756): a text button like Allow and retry; opens the panel under the reason line.
  import { t } from "@/lib/runes/i18n.svelte";

  let { open, disabled, onClick }: { open: boolean; disabled: boolean; onClick: () => void } = $props();
</script>

<button
  type="button"
  data-testid="always-allow"
  aria-expanded={open}
  {disabled}
  onclick={onClick}
  class="flex h-7 shrink-0 cursor-pointer items-center rounded-md border px-2 text-xs font-medium text-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info disabled:cursor-default disabled:opacity-50 max-md:min-h-11 pointer-coarse:min-h-11"
>
  {t("session.toolCard.alwaysAllow")}
</button>
