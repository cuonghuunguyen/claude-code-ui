<script lang="ts">
  // React: MultiFileDiff (lazy wrapper of @pierre/diffs/react): parses the two sides, then draws the library's diff. Nothing shows while the chunk loads (the caller's skeleton does).
  // A large diff (see LARGE_DIFF_LINES) is not parsed until the user asks: the library's diff search of a rewritten large file freezes the page.
  import type { FileContents, FileDiffOptions } from "@pierre/diffs";
  import { boundedPatch, diffGuard, type LineStats } from "@web/diff-stats.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import PierreFileDiff from "./diffs-pierre-file-diff.svelte";
  import { pierre } from "./diffs-pierre.svelte.ts";

  interface Props {
    oldFile: FileContents;
    newFile: FileContents;
    options?: FileDiffOptions<undefined, undefined>;
    class?: string;
    /** Line stats known to the caller (git numstat): skips the line diff of the guard. */
    stats?: LineStats;
    /** True while the large diff notice is shown instead of the diff. */
    held?: boolean;
  }

  let { oldFile, newFile, options, class: className, stats, held = $bindable(false) }: Props = $props();
  const lib = pierre();
  const guard = $derived(diffGuard(newFile.name, oldFile.contents, newFile.contents, stats));
  // Load anyway applies to one pair of texts (callers rebuild the file objects on every render): other texts reset it.
  let forced = $state.raw<{ name: string; before: string; after: string }>();
  const isHeld = $derived(guard.large && !(forced && forced.name === newFile.name && forced.before === oldFile.contents && forced.after === newFile.contents));
  $effect.pre(() => {
    held = isHeld;
  });
  // Parsed once per pair of file objects: the library re-parses and re-highlights on a new diff object.
  const fileDiff = $derived(isHeld ? undefined : lib.current?.processFile(boundedPatch(oldFile.name, newFile.name, oldFile.contents, newFile.contents), { oldFile, newFile }));
</script>

{#if isHeld}
  <div class="flex flex-col items-start gap-2 p-2 text-muted-foreground" data-testid="large-diff">
    <p>{guard.stats ? t("files.changes.largeDiff", { added: guard.stats.added, removed: guard.stats.removed }) : t("files.changes.largeDiffNoStats")}</p>
    <Button size="sm" variant="outline" class="max-md:h-11" onclick={() => (forced = { name: newFile.name, before: oldFile.contents, after: newFile.contents })} data-testid="load-large-diff">{t("files.changes.loadAnyway")}</Button>
  </div>
{:else if fileDiff}
  <PierreFileDiff {fileDiff} {options} class={className} />
{/if}
