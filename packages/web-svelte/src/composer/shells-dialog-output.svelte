<script lang="ts">
  import { untrack } from "svelte";
  import type { ShellOutputResult } from "@claude-ui/protocol";
  import { isRunningShell, type Shell } from "@web/shells.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import { Skeleton } from "@/components/ui/skeleton";
  import { t } from "@/lib/runes/i18n.svelte";
  import ToolBody from "@/transcript/tool-card-tool-body.svelte";

  // shortcut: polls the output file every second while shown; a daemon file watch if many viewers make it heavy.
  const SHELL_POLL_MS = 1000;
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  type Props = { call: Shell; output: (toolUseId: string) => Promise<ShellOutputResult> };
  let { call, output }: Props = $props();
  const running = $derived(isRunningShell(call));
  let out = $state.raw<ShellOutputResult>();
  let error = $state<string>();
  // An older answer must not replace a newer one.
  let sent = 0;
  let shown = 0;
  $effect(() => {
    const id = call.toolUseId;
    const live = running;
    const read = () => {
      const n = ++sent;
      untrack(() => output)(id).then(
        (r) => {
          if (n > shown) ((shown = n), (error = undefined), (out = r));
        },
        (e) => {
          if (n > shown) ((shown = n), (error = message(e)));
        },
      );
    };
    read();
    // While it runs: every second; the effect runs once more when it ends (the final read).
    if (!live) return;
    const timer = setInterval(read, SHELL_POLL_MS);
    return () => clearInterval(timer);
  });
</script>

{#if error}<Banner kind="error">{t("files.shell.outputUnavailable", { error })}</Banner>{/if}
{#if !out && !error}<Skeleton class="h-16 w-full" />{/if}
{#if out}
  <div data-testid="shell-output" class="space-y-1">
    {#if out.truncated}<p class="text-muted-foreground text-xs">{t("files.shell.truncated")}</p>{/if}
    <ToolBody {call} result={{ type: "tool_result", id: `${call.id}:result`, toolUseId: call.toolUseId, output: out.output, isError: call.status === "error" }} tail />
  </div>
{/if}
