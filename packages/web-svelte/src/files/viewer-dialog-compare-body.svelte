<script lang="ts">
  // Two versions of a file (Timeline "Compare with ..."): the diff view of the commit file diff, with the version names above.
  import { diffThemes } from "@web/code-palette.ts";
  import { loadStyle } from "@web/changes-panel-prefs.ts";
  import { DIFF_OPTIONS } from "@web/tool-options.ts";
  import type { CompareSide } from "@web/viewer.ts";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { colorTheme as colorThemeRune, dark as darkRune } from "@/lib/runes/theme.svelte";
  import MultiFileDiff from "./diffs.svelte";

  let { path, old, new: next }: { path: string; old: CompareSide; new: CompareSide } = $props();
  const colorTheme = colorThemeRune();
  const dark = darkRune();
  const narrow = narrowRune();
  let drawn = $state(false);
  let held = $state(false);
  // Stable file objects: @pierre/diffs re-parses and re-highlights the whole file on a new object.
  const oldContent = $derived(old.content);
  const newContent = $derived(next.content);
  const files = $derived({ old: { name: path, contents: oldContent }, new: { name: path, contents: newContent } });
  const options = $derived({
    ...DIFF_OPTIONS,
    theme: diffThemes(colorTheme.current),
    diffStyle: narrow.current ? ("unified" as const) : loadStyle(),
    themeType: dark.current ? ("dark" as const) : ("light" as const),
    disableFileHeader: true,
    onPostRender: () => {
      drawn = true;
    },
  });
  const same = $derived(oldContent === newContent);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-testid="compare-diff">
  <div class="flex shrink-0 items-center gap-2 border-b px-4 py-1 text-muted-foreground text-xs">
    <span class="min-w-0 flex-1 truncate" title={old.label}>{old.label}</span>
    <span aria-hidden="true">↔</span>
    <span class="min-w-0 flex-1 truncate text-right" title={next.label}>{next.label}</span>
  </div>
  <div class="min-h-0 flex-1 overflow-auto text-xs">
    {#if same}
      <p class="p-2 text-muted-foreground">{t("files.timeline.noDifference")}</p>
    {:else}
      {#if !drawn && !held}<p class="p-2 text-muted-foreground">{t("files.changes.loadingDiff")}</p>{/if}
      <MultiFileDiff oldFile={files.old} newFile={files.new} {options} bind:held />
    {/if}
  </div>
</div>
