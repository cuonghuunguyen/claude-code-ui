<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { badgeOf, KIND_COLOR, KIND_KEY, type Kind } from "@web/changes-panel-model.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { kind, untracked }: { kind: Kind; untracked?: boolean } = $props();
  const k = $derived(badgeOf({ kind, untracked }));
</script>

<span class={cn("w-4 shrink-0 text-center font-[530] font-mono text-[11px]", KIND_COLOR[k])} title={t(KIND_KEY[k])} data-testid="change-badge">
  {k}
</span>
