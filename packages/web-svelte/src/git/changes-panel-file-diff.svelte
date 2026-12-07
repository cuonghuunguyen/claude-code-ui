<script lang="ts">
  // `git`: a git mode's file (sides from a commit and the disk, not from the session's calls). `inline`: under its accordion row, which already names the file: only Open in editor above the diff, and no own scroll.
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import MessageSquarePlusIcon from "@lucide/svelte/icons/message-square-plus";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import TextQuoteIcon from "@lucide/svelte/icons/text-quote";
  import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";
  import { diffThemes } from "@web/code-palette.ts";
  import { setDiffSelection } from "@web/changes-focus.ts";
  import { type DiffStyle } from "@web/changes-panel-prefs.ts";
  import type { HunkMeta, Row } from "@web/changes-panel-model.ts";
  import { fileMention } from "@web/files.ts";
  import { diffQuote, diffSelection, hunkAnchor, wireHunk } from "@web/hunk.ts";
  import { selectedLinesRect } from "@web/changes-panel-model.ts";
  import { cn } from "@web/lib/utils";
  import { inDir, relPath } from "@web/paths.ts";
  import { loadedPierre, loadPierre, onPierreLoaded } from "@web/pierre-load.ts";
  import { highlight } from "@web/rec-highlight.ts";
  import { count, offer } from "@web/recommendations.ts";
  import { boundedPatch } from "@web/diff-stats.ts";
  import { DIFF_OPTIONS } from "@web/tool-options.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { Button } from "@/components/ui/button";
  import ImageDiff from "@/files/image-diff.svelte";
  import PierreFileDiff from "@/files/diffs-pierre-file-diff.svelte";
  import VirtualDiff from "@/files/diffs-pierre-virtual-diff.svelte";
  import { panelAsk } from "@/lib/runes/panel-ask.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { colorTheme as colorThemeRune, dark as darkRune } from "@/lib/runes/theme.svelte";
  import InputDiff from "@/transcript/tool-card-input-diff.svelte";
  import SelectionMenu from "@/transcript/selection-menu.svelte";
  import { menuGate } from "@/transcript/selection-menu.svelte.ts";
  import RepoBadge from "./changes-panel-repo-badge.svelte";
  import KindBadge from "./changes-panel-kind-badge.svelte";
  import StatsText from "./changes-panel-stats-text.svelte";
  import SubmoduleBadge from "./changes-panel-submodule-badge.svelte";
  import RepoIcon from "./repo-selector-repo-icon.svelte";


  interface Props {
    row: Row;
    cwd: string;
    style: DiffStyle;
    onOpen: (path: string) => void;
    inline?: boolean;
    git?: boolean;
    branchMode?: boolean;
    onShowRepo?: (rel: string) => void;
    onHunk?: (hunk: { newStart: number; lines: string[] }) => void;
    hunkDisabled?: boolean;
    onSend?: (text: string) => void;
  }
  let { row, cwd, style, onOpen, inline, git, branchMode, onShowRepo, onHunk, hunkDisabled, onSend }: Props = $props();

  const path = $derived(row.path);
  const dark = darkRune();
  const colorTheme = colorThemeRune();
  // Drawn once the highlighter is loaded (seconds on a first load): until then a loading line.
  let drawn = $state(false);
  // One header per file, like OpenCode's (file header off in the library): the panel's own, with the relative path.
  let range = $state.raw<SelectedLineRange | null>(null);
  let box = $state<HTMLDivElement>();
  let selecting = false;
  let selSeq = $state(0);
  let scroller = $state<HTMLDivElement>();
  // Under an accordion row (which is itself virtual) a loaded large diff scrolls in its own bounded box.
  let bigBox = $state<HTMLDivElement>();
  const selectable = $derived(onSend !== undefined);

  const options = $derived({
    ...DIFF_OPTIONS,
    theme: diffThemes(colorTheme.current),
    diffStyle: style,
    themeType: dark.current ? ("dark" as const) : ("light" as const),
    disableFileHeader: true,
    onPostRender: () => {
      drawn = true;
    },
    // Line numbers: click, Shift+click or drag. The box takes focus so Alt+K works right after a click.
    enableLineSelection: selectable,
    onLineSelected: (r: SelectedLineRange | null) => {
      // GH-722: a new selection (not each change of its end) counts for the Add to chat recommendation; Show me brings the selection menu back (the click on the toast dismissed it) and rings its button.
      if (r && !selecting) offer("sendSelection", { n: count("diffSelect") }, () => showMenu());
      selecting = r !== null;
      range = r;
      selSeq += 1;
      // The diff's scroll box when it has one: End, Home and Page keys then scroll it (Alt+K bubbles to the box).
      if (r) ((inline ? bigBox : scroller) ?? box)?.focus({ preventScroll: true });
    },
  });
  const files = $derived(row.before === undefined || row.after === undefined ? undefined : { old: { name: row.oldPath ?? path, contents: row.before }, new: { name: path, contents: row.after } });
  const same = $derived(files !== undefined && row.before === row.after);
  // The library's own parse of the two sides: hunk Rollback (GH-558, one button after the last change of each hunk) and the line selection read it.
  let pierre = $state.raw(loadedPierre());
  $effect(() => {
    if (pierre) return;
    const off = onPierreLoaded(() => (pierre = loadedPierre()));
    void loadPierre().catch(() => undefined);
    return off;
  });
  // A large diff (see LARGE_DIFF_LINES) is not parsed until the user asks: the library's diff search of a rewritten large file freezes the page. The component is keyed by file, so the choice resets with it.
  let force = $state(false);
  const held = $derived(!!row.large && !force);
  const parsed = $derived.by(() => {
    if (!pierre || !files || same || held) return undefined;
    // The patch is the library's own when its search ends in time, else the whole file replaced; the library parses the patch as it does its own.
    return pierre.processFile(boundedPatch(files.old.name, files.new.name, files.old.contents, files.new.contents), { oldFile: files.old, newFile: files.new });
  });
  // The annotation carries no data (the options type is not generic): the hunk is found again by its line.
  const anchors = $derived.by(() => {
    if (!onHunk) return undefined;
    const p = parsed;
    const at = new Map<string, HunkMeta>();
    p?.hunks.forEach((_, i) => {
      const a = hunkAnchor(p, i);
      if (a) at.set(`${a.side}:${a.lineNumber}`, { index: i, first: a.first, last: a.last });
    });
    return p && { at, lines: [...at.keys()].map((k): DiffLineAnnotation<unknown> => ({ side: k.startsWith("a") ? "additions" : "deletions", lineNumber: Number(k.split(":")[1]), metadata: undefined })) };
  });
  // GH-722: the palette's Add selection to chat (changes-focus.ts) knows whether lines are selected; its ask sends them.
  const focusId = Symbol("diff");
  $effect(() => {
    setDiffSelection(focusId, range !== null);
    return () => setDiffSelection(focusId, false);
  });
  const sub = $derived(row.submodule);
  const nested = $derived(row.nested);
  // Add to prompt for the file (nothing selected, like the Files tab; a deleted file is not on disk) or the selected diff lines.
  const send = () => {
    const rel = relPath(path, cwd).replace(/\\/g, "/");
    const text = (range && parsed && diffSelection(parsed, range, rel)) || (row.kind === "D" ? undefined : fileMention(path, cwd));
    if (text) onSend?.(text);
  };
  const canSend = $derived(!!onSend && !sub && !nested && !row.image && !row.error && !same && !!files);
  // The diff that has selected lines takes the palette's Add selection to chat; the others leave the ask.
  panelAsk(
    () => "sendSelection",
    () => {
      if (!range || !canSend) return false;
      send();
    },
  );
  // The selection menu (Add to chat, Quote) shows 150 ms after the selection stops changing.
  const gate = menuGate(
    () => String(selSeq),
    () => !!range && canSend && !!parsed,
  );
  const showMenu = () => {
    gate.show();
    const poll = (n: number) => !highlight('[data-testid="selection-menu-add"]') && n > 0 && setTimeout(() => poll(n - 1), 50);
    poll(20);
  };
  const quote = () => {
    const text = range && parsed && diffQuote(parsed, range);
    if (text) onSend?.(text);
  };
  const dirtyText = $derived(row.dirty ? t("files.changes.dirtyText", { count: row.dirty }) : "");
</script>

{#snippet addIcon()}<MessageSquarePlusIcon />{/snippet}
{#snippet quoteIcon()}<TextQuoteIcon />{/snippet}
{#snippet virtual(root: HTMLElement)}
  {#if parsed}
    <VirtualDiff fileDiff={parsed} {options} scrollRoot={root} lineAnnotations={anchors?.lines} renderAnnotation={annotation} />
  {/if}
{/snippet}
{#snippet annotation(a: DiffLineAnnotation<unknown>)}
  {@const m = anchors?.at.get(`${a.side}:${a.lineNumber}`)}
  {#if m && parsed}
    <div class="flex justify-end px-2 py-0.5">
      <Button
        size="sm"
        variant="ghost"
        class="h-7 max-md:h-11"
        disabled={hunkDisabled}
        aria-label={t("files.changes.rollbackHunkLabel", { from: m.first, to: m.last })}
        onclick={() => onHunk?.(wireHunk(parsed, m.index))}
        data-testid="hunk-rollback"
      >
        <RotateCcwIcon /> {t("files.changes.rollbackHunk")}
      </Button>
    </div>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={box}
  tabindex="-1"
  class={cn("outline-none", inline ? "flex flex-col border-t" : "flex min-h-0 min-w-0 flex-1 flex-col")}
  data-testid="file-diff"
  data-part="file-diff"
  data-diff-style={style}
  onkeydown={(e) => {
    // `code`: Option+K types "˚" on macOS.
    if (selectable && canSend && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyK") {
      e.preventDefault();
      send();
    }
  }}
>
  {#if inline}
    {#if !sub && !nested && inDir(path, cwd)}
      <div class="flex justify-end gap-1 px-2 pt-1">
        <Button size="sm" variant="ghost" class="h-11" onclick={() => onOpen(path)} data-testid="open-in-editor">
          <SquareArrowOutUpRightIcon /> {t("files.panel.openInEditor")}
        </Button>
      </div>
    {/if}
  {:else}
    <div class="@container flex h-10 shrink-0 items-center gap-2 border-b px-3" data-testid="file-diff-header">
      {#if !nested}<KindBadge kind={row.kind} untracked={row.untracked} />{/if}
      {#if nested}
        <RepoIcon kind="nested" />
      {:else if sub}
        <ArchiveIcon class="size-4 shrink-0" aria-hidden="true" />
      {:else}
        <FileIcon {path} class="size-4 shrink-0" />
      {/if}
      <span class="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs" title={path}>
        {row.oldShown ? `${row.oldShown} → ${relPath(path, cwd)}` : relPath(path, cwd)}
      </span>
      {#if sub}<SubmoduleBadge />{/if}
      {#if nested}<RepoBadge />{/if}
      {#if row.stats}<StatsText stats={row.stats} />{/if}
      <!-- The files pane shows only tabs inside cwd, so a file outside it has no Open in editor (OpenCode lists only project files). -->
      {#if !sub && !nested && inDir(path, cwd)}
        <Button size="sm" variant="ghost" class="@max-xl:size-8 @max-xl:shrink-0 @max-xl:px-0 max-md:size-11!" title={t("files.panel.openInEditor")} aria-label={t("files.panel.openInEditor")} onclick={() => onOpen(path)} data-testid="open-in-editor">
          <SquareArrowOutUpRightIcon /> <span class="hidden @xl:inline">{t("files.panel.openInEditor")}</span>
        </Button>
      {/if}
    </div>
  {/if}
  <!-- Focusable (not a tab stop): a click in the diff focuses the box that scrolls it (this one, or the loaded large diff's own box under an accordion row), so the browser's End, Home and Page keys scroll the diff. -->
  <div bind:this={scroller} tabindex="-1" class={cn("text-xs outline-none", !inline && "min-h-0 flex-1 overflow-auto p-2")}>
    {#if sub}
      <p class="p-2 text-muted-foreground" data-testid="submodule-detail">
        {#if row.dirtyOnly}
          {t("files.changes.sub", { path: relPath(path, cwd) })}
        {:else if sub.from}
          {t("files.changes.subAt", { path: relPath(path, cwd) })} <span class="font-mono">{sub.from.slice(0, 7)}</span> {branchMode ? t("files.changes.atMergeBase") : t("files.changes.inHead")}
        {:else}
          {t("files.changes.subAdded", { path: relPath(path, cwd) })}
        {/if}
        {#if dirtyText}
          <span data-testid="submodule-dirty">
            {row.dirtyOnly ? ": " : " · "}{dirtyText}
          </span>
        {/if}
      </p>
    {/if}
    {#if nested}
      <p class="p-2 text-muted-foreground" data-testid="nested-detail">
        {t("files.changes.nested", { path: relPath(path, cwd) })}{nested.branch ? ` (${nested.branch})` : ""}
      </p>
    {/if}
    {#if row.repoRel !== undefined && onShowRepo}
      <div class="px-2 pb-2">
        <Button size="sm" variant="outline" class="max-md:h-11" onclick={() => onShowRepo(row.repoRel!)} data-testid="show-repo-changes">
          {t("files.changes.showIn", { rel: row.repoRel })}
        </Button>
      </div>
    {/if}
    {#if !sub && !nested && row.error}
      <p role={row.notice ? "status" : undefined} class={cn("p-2", row.notice ? "text-muted-foreground" : "text-destructive")}>{row.error}</p>
    {/if}
    {#if !sub && !nested && !row.error && !row.image && held && files && !same}
      <div class="flex flex-col items-start gap-2 p-2 text-muted-foreground" data-testid="large-diff">
        <p>{row.stats ? t("files.changes.largeDiff", { added: row.stats.added, removed: row.stats.removed }) : t("files.changes.largeDiffNoStats")}</p>
        <Button size="sm" variant="outline" class="max-md:h-11" onclick={() => (force = true)} data-testid="load-large-diff">{t("files.changes.loadAnyway")}</Button>
      </div>
    {:else if !sub && !nested && !row.error && !row.image && (row.after === undefined || (files && !same && !drawn))}
      <p class="p-2 text-muted-foreground" data-testid="diff-loading">
        {t("files.changes.loadingDiff")}
      </p>
    {/if}
    {#if row.image}
      <ImageDiff {path} before={row.image.before} after={row.image.after} split={style === "split"} />
    {:else if same}
      <p class="p-2 text-muted-foreground">{git ? (row.kind === "R" ? t("files.changes.renamedOnly") : t("files.changes.noContent")) : t("files.changes.noAgainstBefore")}</p>
    {:else if files}
      {#if parsed}
        {#if row.large}
          <!-- Loaded large diff: only the lines near the view are drawn, coloured by a worker. -->
          {#if inline}
            <div bind:this={bigBox} tabindex="-1" class="max-h-[70dvh] overflow-auto outline-none">
              {#if bigBox}{@render virtual(bigBox)}{/if}
            </div>
          {:else if scroller}
            {@render virtual(scroller)}
          {/if}
        {:else}
          <PierreFileDiff fileDiff={parsed} {options} lineAnnotations={anchors?.lines} renderAnnotation={annotation} />
        {/if}
      {/if}
    {:else if !row.error && row.after !== undefined}
      <div class="flex flex-col gap-2">
        <p class="text-muted-foreground">{t("files.changes.beforeUnknown")}</p>
        {#each row.change?.calls ?? [] as c (c.id)}
          <InputDiff tool={c.tool} input={c.input} diffStyle={style} fileHeader={false} />
        {/each}
      </div>
    {/if}
  </div>
  {#if gate.shown && range}
    <SelectionMenu
      anchor={() => selectedLinesRect(box ?? null, inline ? (row.large && force ? bigBox : undefined) : scroller)}
      source={() => box ?? null}
      onDismiss={gate.dismiss}
      actions={[
        { id: "add", label: t("common.selection.addToChat"), icon: addIcon, title: t("files.panel.sendSelectionTitle"), onSelect: send },
        { id: "quote", label: t("session.quote.button"), icon: quoteIcon, onSelect: quote },
      ]}
    />
  {/if}
</div>
