<script lang="ts">
  // Fence renderer of `visualize` (GH-690): a placeholder while it streams (re-highlighting a growing HTML block per token stalls the UI), the frame once closed.
  // A fence that is only an absolute .html path draws that file, read from the session's side.
  import { untrack } from "svelte";
  import { CwdContext, VisualizeReadContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import VisualizeBlock from "./visualize-block.svelte";
  import type { FenceProps } from "./context";
  import { FILE, fileName, lastFile } from "./visualize";

  let { code, isIncomplete }: FenceProps = $props();
  const read = VisualizeReadContext.get();
  const cwd = CwdContext.get();
  const path = $derived(code.trim());
  const isFile = $derived(!isIncomplete && FILE.test(path));
  // A derived string: the read runs again only when the folder changes, not on every update of the session object behind `cwd`.
  const dir = $derived(cwd.current);
  let html = $state<string | { error: string } | undefined>();
  // Depends on the path and folder only (React: deps [read, path, cwd]). The reader reads the connection's state (client, sides); tracked, every
  // session list refresh or session event re-read the file and remounted the frame (a reload and a height jump on screen).
  $effect(() => {
    if (!isFile) return;
    const p = path;
    const d = dir;
    const key = `${d}\0${p}`;
    let live = true;
    // The last text of this file draws at once (a block remounted by the virtualized timeline); the read below refreshes it.
    html = lastFile.get(key);
    if (!read) return void (html = { error: "no reader" });
    untrack(() => read(p, d)).then(
      (c) => live && (lastFile.set(key, c), (html = c)),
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
