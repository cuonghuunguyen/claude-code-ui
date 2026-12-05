<script lang="ts">
  // The rule that will be saved and the scope to save it for; a call with no rule gets the reason and Cancel only.
  import type { ToolCall } from "@web/store.ts";
  import { PANEL_BUTTON } from "@web/tool-card-logic.ts";
  import { LocalSettingsFileContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  let { call, rule, pending, error, onCancel, onPick }: { call: ToolCall; rule?: string; pending?: "session" | "local"; error?: string; onCancel: () => void; onPick: (scope: "session" | "local") => void } = $props();
  const fileOf = LocalSettingsFileContext.get();
  let file = $state<string>();
  $effect(() => {
    if (!rule || !fileOf) return;
    let live = true;
    fileOf().then(
      (f) => live && (file = f),
      () => {},
    );
    return () => void (live = false);
  });
  const agent = $derived(call.tool === "Agent" || call.tool === "Task" || call.tool === "Monitor");
</script>

<div data-testid="always-allow-panel" class="flex flex-col gap-2 px-3 pb-2 text-xs">
  {#if rule}
    <p class="text-muted-foreground">
      {t("session.toolCard.alwaysAllowRule")} <code data-testid="always-allow-rule" class="break-all font-mono text-foreground">{rule}</code>
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" data-testid="always-allow-session" disabled={!!pending} aria-busy={pending === "session"} onclick={() => onPick("session")} class={PANEL_BUTTON}>
        {t("session.toolCard.alwaysAllowSession")}
      </button>
      <button type="button" data-testid="always-allow-local" disabled={!!pending} aria-busy={pending === "local"} onclick={() => onPick("local")} class={PANEL_BUTTON}>
        {t("session.toolCard.alwaysAllowLocal")}
      </button>
      <button type="button" data-testid="always-allow-cancel" disabled={!!pending} onclick={onCancel} class={PANEL_BUTTON}>
        {t("session.toolCard.alwaysAllowCancel")}
      </button>
    </div>
    <p data-testid="always-allow-local-hint" class="break-all text-muted-foreground">
      {file ? t("session.toolCard.alwaysAllowLocalHint", { file }) : t("session.toolCard.alwaysAllowLocalHintGeneric")}
    </p>
  {:else}
    <p data-testid="always-allow-unavailable" class="text-muted-foreground">
      {t(agent ? "session.toolCard.alwaysAllowUnavailableAgent" : "session.toolCard.alwaysAllowUnavailable", { tool: call.tool })}
    </p>
    <div>
      <button type="button" data-testid="always-allow-cancel" onclick={onCancel} class={PANEL_BUTTON}>
        {t("session.toolCard.alwaysAllowCancel")}
      </button>
    </div>
  {/if}
  {#if error}
    <p role="alert" data-testid="always-allow-error" class="text-destructive">
      {error}
    </p>
  {/if}
</div>
