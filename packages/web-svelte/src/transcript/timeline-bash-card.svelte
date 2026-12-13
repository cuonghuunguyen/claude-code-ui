<script lang="ts">
  import type { Part } from "@claude-ui/protocol";
  import type { ToolCall } from "@web/store.ts";
  import { BackgroundShellContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import BackgroundButton from "./tool-card-background-button.svelte";
  import ToolBody from "./tool-card-tool-body.svelte";

  let { part }: { part: Extract<Part, { type: "bash" }> } = $props();
  const output = $derived([part.stdout, part.stderr].filter(Boolean).join("\n"));
  const call = $derived<ToolCall>({ type: "tool_call", id: part.id, toolUseId: part.id, tool: "Bash", input: { command: part.command }, status: part.status === "running" ? "running" : "done" });
  const result = $derived(output ? { type: "tool_result" as const, id: `${part.id}:result`, toolUseId: part.id, output, isError: part.status === "error" } : undefined);
  const status = $derived(part.status === "running" ? (part.shell ? t("app.timeline.bashBackground") : t("app.timeline.bashRunning")) : part.status === "stopped" ? t("app.timeline.bashStopped") : part.exitCode ? t("app.timeline.bashExit", { code: part.exitCode }) : undefined);
  // Run in background (GH-485): at once while the command runs, the daemon keeps the process.
  const toBackground = BackgroundShellContext.get();
  let moving = $state.raw<{ error?: string }>();
  const canBackground = $derived(!!toBackground && part.status === "running" && !part.shell);
</script>

<!-- Bash mode: what the user ran (`!command`) and its output, always open; a status line while running, stopped or failed. -->
<div data-testid="bash-card" data-status={part.status} data-shell={part.shell} class="space-y-1">
  <ToolBody {call} {result} />
  <div class="flex items-center gap-2">
    {#if status}<p class="text-muted-foreground text-xs">{status}</p>{/if}
    {#if canBackground}
      <BackgroundButton
        pending={!!moving && !moving.error}
        onClick={() => {
          moving = {};
          toBackground!(part.id).catch((e: Error) => (moving = { error: e.message }));
        }}
      />
    {/if}
  </div>
  {#if canBackground && moving?.error}
    <p role="alert" data-testid="run-in-background-error" class="text-destructive text-xs">
      {t("app.timeline.backgroundFailed", { message: moving.error })}
    </p>
  {/if}
</div>
