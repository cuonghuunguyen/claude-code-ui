<script lang="ts">
  // The result line of a git operation of one repository (Graph: fetch, push, pull; Changes: commit), from the per-repository op store.
  import XIcon from "@lucide/svelte/icons/x";
  import { dismissRemoteResult } from "@web/git-remote-ops.ts";
  import { Button } from "@/components/ui/button";
  import { remoteOp } from "@/lib/runes/git-remote-ops.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Nothing while the repository has no result. `testId`: `<testId>` on the line, `errorId` on git's error text. */
  let { cwd, testId = "graph-remote-result", errorId = "graph-remote-error" }: { cwd: string; testId?: string; errorId?: string } = $props();
  const op = remoteOp(() => cwd);
  const result = $derived(op.current.result);
</script>

{#if result}
  <div class="flex shrink-0 items-start gap-2 border-b px-3 py-1.5 text-sm" data-testid={testId}>
    {#if result.ok}
      <div role="status" class="min-w-0 flex-1 text-muted-foreground">
        {result.text}
        {#if result.output}
          <details>
            <summary class="cursor-pointer">{t("files.graph.output")}</summary>
            <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-xs">{result.output}</pre>
          </details>
        {/if}
      </div>
    {:else}
      <div role="alert" class="min-w-0 flex-1 text-destructive">
        <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-xs" data-testid={errorId}>{result.text}</pre>
      </div>
    {/if}
    <Button size="icon-sm" variant="ghost" class="max-md:size-11" aria-label={t("files.dismiss")} onclick={() => dismissRemoteResult(cwd)}>
      <XIcon />
    </Button>
  </div>
{/if}
