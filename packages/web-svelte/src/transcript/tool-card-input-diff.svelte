<script lang="ts">
  // The Edit/Write diff of a tool input; `fallback` while the input is incomplete. Also used by the permission panel.
  import type { Snippet } from "svelte";
  import { diffThemes } from "@web/code-palette.ts";
  import { relPath } from "@web/paths.ts";
  import { editFiles } from "@web/tools.ts";
  import { DIFF_OPTIONS } from "@web/tool-options.ts";
  import { skeletonRows } from "@web/tool-card-logic.ts";
  import { CwdContext } from "@/lib/context";
  import { colorTheme, dark } from "@/lib/runes/theme.svelte";
  import DiffSkeleton from "../files/diffs-diff-skeleton.svelte";

  interface Props {
    tool: string;
    input: unknown;
    fallback?: Snippet;
    diffStyle?: "unified" | "split";
    /** False under a header of the caller's own (changes tab). */
    fileHeader?: boolean;
  }

  let { tool, input, fallback, diffStyle = "unified", fileHeader = true }: Props = $props();
  const cwd = CwdContext.get();
  const isDark = dark();
  const theme = colorTheme();
  const files = $derived.by(() => {
    const f = editFiles(tool, input);
    if (!f) return undefined;
    // File header (icon, path, +N -N) like OpenCode's diff card; the path relative to cwd.
    const name = relPath(f.newFile.name, cwd.current);
    return { oldFile: { ...f.oldFile, name }, newFile: { ...f.newFile, name } };
  });
  const options = $derived({ ...DIFF_OPTIONS, theme: diffThemes(theme.current), diffStyle, themeType: isDark.current ? ("dark" as const) : ("light" as const), disableFileHeader: !fileHeader });
  // React: lazy MultiFileDiff in Suspense.
  const load = import("../files/diffs.svelte");
</script>

{#if !files}
  {@render fallback?.()}
{:else}
  <div class="overflow-hidden rounded-md border text-xs" data-testid="edit-diff">
    {#await load}
      <DiffSkeleton rows={skeletonRows(tool, input, files)} header={fileHeader} />
    {:then m}
      <m.default oldFile={files.oldFile} newFile={files.newFile} {options} />
    {/await}
  </div>
{/if}
