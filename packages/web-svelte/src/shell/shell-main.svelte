<script lang="ts">
  // The `main` snippet (App.tsx 4497-4537): the session tabs, the pane tab bodies, the split hint and the split drop overlay.
  import { isPaneRef } from "@web/pane-ref.ts";
  import { REFUSAL_TEXT } from "@web/split.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import ShellPaneTabBody from "./shell-pane-tab-body.svelte";
  import ShellSessionTabs from "./shell-session-tabs.svelte";

  const app = useApp();
  const drop = $derived(app.split.drop.state);
  const box = $derived(drop ? `left: ${drop.box.left}px; top: ${drop.box.top}px; width: ${drop.box.width}px; height: ${drop.box.height}px` : undefined);
</script>

<ShellSessionTabs />
{#each app.ws.tabs.filter(isPaneRef) as ref (ref)}
  <ShellPaneTabBody {ref} />
{/each}
{#if app.split.splitCramped}
  <div class="order-first flex shrink-0 items-center gap-2 border-b px-3 py-1 text-muted-foreground text-xs" data-testid="split-hint" role="status">
    <span class="min-w-0 truncate">{t("app.main.splitHidden")}</span>
    <button type="button" class="shrink-0 cursor-pointer rounded-sm px-1.5 py-0.5 text-foreground underline underline-offset-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" onclick={() => app.split.joinSplits()}>
      {t("app.main.closeSplit")}
    </button>
  </div>
{/if}
{#if drop}
  <div
    aria-hidden="true"
    data-testid="split-drop"
    data-zone={drop.zone}
    data-refused={drop.refused}
    class={`pointer-events-none absolute z-10 rounded-xl outline-2 -outline-offset-2 ${drop.refused ? "flex items-center justify-center bg-muted/80 px-3 text-center text-muted-foreground text-sm outline-border" : "bg-ring/15 outline-ring"}`}
    style={box}
  >
    {#if drop.refused}{REFUSAL_TEXT[drop.refused]}{/if}
  </div>
{/if}
