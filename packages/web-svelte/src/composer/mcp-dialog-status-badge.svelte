<script lang="ts">
  import { statusIcon, statusLabel } from "@web/mcp.ts";
  import { locale } from "@/lib/runes/i18n.svelte";

  const ICON_COLOR: Record<string, string> = { connected: "text-success", failed: "text-destructive", "needs-auth": "text-warning" };

  let { status }: { status: string } = $props();
  // statusLabel reads the catalog without a rune: re-run it when the language changes.
  const label = $derived((locale().locale, statusLabel(status)));
</script>

<span class="flex shrink-0 items-center gap-1 text-[13px] text-muted-foreground" data-testid="mcp-status">
  <span aria-hidden="true" class={ICON_COLOR[status] ?? "text-faint"}>
    {statusIcon(status)}
  </span>
  {label}
</span>
