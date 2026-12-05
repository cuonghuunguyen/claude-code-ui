<script lang="ts">
  // Fence renderer of `visualize` (GH-690): a placeholder while it streams (re-highlighting a growing HTML block per token stalls the UI), the frame once closed.
  // A fence that is only an absolute .html path draws that file, read from the session's side.
  import { CwdContext, VisualizeReadContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import VisualizeBlock from "./visualize-block.svelte";
  import type { FenceProps } from "./context";
  import { FILE, fileName } from "./visualize";

  let { code, isIncomplete }: FenceProps = $props();
  const read = VisualizeReadContext.get();
  const cwd = CwdContext.get();
  const path = $derived(code.trim());
  const isFile = $derived(!isIncomplete && FILE.test(path));
  let html = $state<string | { error: string } | undefined>();
  $effect(() => {
    if (!isFile) return;
    const p = path;
    const dir = cwd.current;
    let live = true;
    html = undefined;
    if (!read) return void (html = { error: "no reader" });
    read(p, dir).then(
      (c) => live && (html = c),
      (e: unknown) => live && (html = { error: e instanceof Error ? e.message : String(e) }),
    );
    return () => void (live = false);
  });
</script>

{#if isIncomplete}
  <div data-testid="visualize-pending" class="text-muted-foreground text-xs">{t("visualize.drawing")}</div>
{:else if !isFile}
  <VisualizeBlock {code} />
{:else if typeof html === "string"}
  <VisualizeBlock code={html} name={fileName(path)} />
{:else}
  <div data-testid={html ? "visualize-error" : "visualize-pending"} class="text-muted-foreground text-xs">
    {html ? t("visualize.unavailable", { path, error: html.error }) : t("visualize.drawing")}
  </div>
{/if}
