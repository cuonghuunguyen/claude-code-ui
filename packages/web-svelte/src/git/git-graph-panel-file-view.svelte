<script lang="ts">
  // The diff of one file: both sides come from `load` (read again when `loadKey` changes); `back` names the view the Back button returns to.
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import type { GitFileChange } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { diffThemes } from "@web/code-palette.ts";
  import { readFailure } from "@web/files.ts";
  import { storedStyle } from "@web/git-graph-panel-model.ts";
  import { cn } from "@web/lib/utils";
  import { DIFF_OPTIONS } from "@web/tool-options.ts";
  import { untrack } from "svelte";
  import { Button } from "@/components/ui/button";
  import MultiFileDiff from "@/files/diffs.svelte";
  import { colorTheme } from "@/lib/runes/theme.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import KindBadge from "./changes-panel-kind-badge.svelte";
  import StatsText from "./changes-panel-stats-text.svelte";

  type Sides = { before: string; after: string };
  let { file: f, load, loadKey, back, dark, narrow, onBack }: { file: GitFileChange; load: () => Promise<Sides>; loadKey: string; back: string; dark: boolean; narrow: boolean; onBack: () => void } = $props();

  const theme = colorTheme();
  let sides = $state.raw<Sides>();
  let err = $state.raw<{ text: string; notice: boolean }>();
  let drawn = $state(false);
  let held = $state(false);
  $effect(() => {
    void loadKey;
    void f.path;
    let live = true;
    untrack(load).then(
      (x) => live && (sides = x),
      (e: RequestError) => live && (err = readFailure(e)),
    );
    return () => void (live = false);
  });
  // Stable file objects: @pierre/diffs re-parses and re-highlights the whole file on a new object (seconds on a big file).
  const files = $derived(sides && { old: { name: f.oldPath ?? f.path, contents: sides.before }, new: { name: f.path, contents: sides.after } });
  const options = $derived({ ...DIFF_OPTIONS, theme: diffThemes(theme.current), diffStyle: narrow ? ("unified" as const) : storedStyle(), themeType: dark ? ("dark" as const) : ("light" as const), disableFileHeader: true, onPostRender: () => void (drawn = true) });
</script>

<div class="flex min-h-0 flex-1 flex-col" data-testid="commit-file-diff">
  <div class="flex shrink-0 items-center gap-2 border-b px-2 py-1">
    <Button size="sm" variant="ghost" class="max-md:h-11" onclick={onBack} data-testid="commit-back">
      <ArrowLeftIcon /> {back}
    </Button>
    <KindBadge kind={f.status} />
    <span class="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs" title={f.path}>
      {f.path}
    </span>
    {#if f.added !== undefined}<StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />{/if}
  </div>
  <div class="min-h-0 flex-1 overflow-auto text-xs">
    {#if err}
      <p role={err.notice ? "status" : undefined} class={cn("p-2", err.notice ? "text-muted-foreground" : "text-destructive")}>{err.text}</p>
    {/if}
    {#if !err && (!sides || (sides.before !== sides.after && !drawn && !held))}
      <p class="p-2 text-muted-foreground">{t("files.changes.loadingDiff")}</p>
    {/if}
    {#if sides && sides.before === sides.after}
      <p class="p-2 text-muted-foreground">{f.status === "R" ? t("files.changes.renamedOnly") : t("files.changes.noContent")}</p>
    {/if}
    {#if sides && sides.before !== sides.after && files}
      <MultiFileDiff oldFile={files.old} newFile={files.new} {options} stats={f.added !== undefined ? { added: f.added, removed: f.removed ?? 0 } : undefined} bind:held />
    {/if}
  </div>
</div>
