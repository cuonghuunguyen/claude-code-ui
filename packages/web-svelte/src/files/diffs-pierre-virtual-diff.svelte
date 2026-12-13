<script lang="ts">
  // React: none. PierreFileDiff for a loaded large diff: the library's VirtualizedFileDiff, so only the lines near the view are in the DOM,
  // and a worker pool (pierre-worker.ts) colours them; the main thread draws a plain window. Same props and life cycle as diffs-pierre-file-diff.svelte.
  // Without a pool (no Worker, start failed) the diff is drawn as plain text: the library would otherwise colour the whole diff on the main thread.
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { DiffLineAnnotation, FileDiff, FileDiffMetadata, FileDiffOptions } from "@pierre/diffs";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";
  import { diffWorkerPool } from "@web/pierre-worker.ts";
  import { diffRows, heightFloor, holdHeightWhilePressed, jumpKeys, keepAtEnd, measureRowHeights, rowGeometry, rowHeightWriter, type RowGeometry } from "@web/diff-row-heights.ts";
  import { pierre } from "./diffs-pierre.svelte.ts";

  interface Props {
    fileDiff: FileDiffMetadata;
    options: FileDiffOptions<undefined, undefined>;
    /** The element that scrolls the diff. */
    scrollRoot: HTMLElement;
    lineAnnotations?: DiffLineAnnotation<unknown>[];
    renderAnnotation?: Snippet<[DiffLineAnnotation<unknown>]>;
  }

  let { fileDiff, options, scrollRoot, lineAnnotations, renderAnnotation }: Props = $props();
  type Instance = FileDiff<any, any>;
  const lib = pierre();
  let host = $state<HTMLElement>();
  let content = $state<HTMLElement>();
  let instance = $state.raw<Instance>();
  // undefined: not started; null: no pool (plain text)
  let pool = $state.raw<WorkerPoolManager | null>();
  let lastOptions: unknown;
  let stop = () => {};
  // The library's row height (20px); the app does not change it.
  const lineHeight = 20;

  $effect(() => {
    const theme = untrack(() => options.theme);
    let live = true;
    void diffWorkerPool(theme!).then((p) => live && (pool = p ?? null));
    return () => (live = false);
  });

  // The pool owns the theme: a theme switch goes to it.
  $effect(() => {
    const theme = options.theme;
    if (pool && theme) void pool.setRenderOptions({ theme }).catch(() => undefined);
  });

  const lines = $derived(Math.max(fileDiff.additionLines.length, fileDiff.deletionLines.length));
  // Wrapped rows: the library knows a row's height only once it has drawn it, so the scroll range would grow as the user scrolls and End or
  // a scrollbar drag to the bottom would stop short. Every row is laid out off screen with a drawn row's style and width, and its height goes
  // to the library (diff-row-heights.ts); again when that style or width changes. For that a row's width must not depend on which rows are
  // drawn: the line number column fits the largest number (the library's own minimum) and the code columns share the rest.
  const FIXED_COLUMNS = "[data-diff][data-overflow=wrap]{--diffs-grid-number-column-width:max-content;--diffs-code-grid:var(--diffs-grid-number-column-width) minmax(0,1fr)}";
  // Split: each code column has its own width (the addition column has a border), so a drawn row of each side gives its side's geometry.
  let geometry = $state.raw<{ key: string; del: RowGeometry; add: RowGeometry }>();
  const remeasure = () => {
    const root = host?.shadowRoot;
    const line = (code: string) => root?.querySelector(`${code} [data-content] > [data-line]`);
    const any = line("");
    if (!any) return;
    const del = rowGeometry(line("[data-code][data-deletions]") ?? any);
    const add = rowGeometry(line("[data-code][data-additions]") ?? any);
    const key = `${del.key}||${add.key}`;
    if (key !== geometry?.key) geometry = { key, del, add };
  };
  let pressed: ReturnType<typeof holdHeightWhilePressed> | undefined;
  const floor = () => host && !pressed?.held() && heightFloor(host, instance);
  const opts = $derived({
    ...options,
    unsafeCSS: `${options.unsafeCSS ?? ""}${FIXED_COLUMNS}`,
    onPostRender: (...a: Parameters<NonNullable<FileDiffOptions<undefined, undefined>["onPostRender"]>>) => {
      options.onPostRender?.(...a);
      if (a[2] !== "unmount") {
        floor();
        remeasure();
      }
    },
    ...(pool === null ? { tokenizeMaxLength: Math.max(0, lines - 1) } : {}),
  });

  $effect(() => {
    if (content) return keepAtEnd(scrollRoot, content);
  });
  $effect(() => jumpKeys(scrollRoot));
  $effect(() => {
    if (!host) return;
    const p = (pressed = holdHeightWhilePressed(scrollRoot, host, floor));
    return () => {
      p.cancel();
      pressed = undefined;
    };
  });

  // A width change of the scroll box re-lays the rows out (the library draws again on it, but the drawn row may keep its old width until then).
  $effect(() => {
    const ro = new ResizeObserver(() => remeasure());
    ro.observe(scrollRoot);
    return () => ro.disconnect();
  });

  $effect(() => {
    const inst = instance;
    const g = geometry;
    const diff = fileDiff;
    const split = options.diffStyle === "split";
    const annotations = lineAnnotations;
    const rendered = host?.shadowRoot;
    if (!inst || !g || !rendered) return;
    return untrack(() => {
      const { rows, byAdd, byDel } = diffRows(diff, split);
      // A line annotation (the hunk Rollback button) is drawn under its row: its slotted content, laid out once at the row's width.
      const notes = new Map<number, { el: HTMLElement; width: number }>();
      for (const a of annotations ?? []) {
        const row = (a.side === "deletions" ? byDel : byAdd).get(a.lineNumber - 1);
        const el = host?.querySelector(`:scope > [slot="${slotName(a)}"]`);
        if (row !== undefined && el instanceof HTMLElement) notes.set(row, { el, width: (a.side === "deletions" ? g.del : g.add).width });
      }
      const writer = rowHeightWriter({ instance: inst, root: scrollRoot, rendered, split });
      const stopMeasure = measureRowHeights({
        rows,
        geometry: g.del,
        addGeometry: split ? g.add : g.del,
        lineHeight,
        extra: (index, probe) => {
          const note = notes.get(index);
          if (!note) return 0;
          const copy = note.el.cloneNode(true) as HTMLElement;
          for (const n of [copy, ...copy.querySelectorAll("[data-testid],[id]")]) n.removeAttribute("data-testid"), n.removeAttribute("id");
          copy.style.width = `${note.width}px`;
          probe.append(copy);
          const h = copy.getBoundingClientRect().height;
          copy.remove();
          return h;
        },
        onSlice: (deltas) => writer.write(deltas, floor),
      });
      return () => {
        stopMeasure();
        writer.cancel();
      };
    });
  });

  $effect(() => {
    const p = lib.current;
    if (!p || !host || !content || pool === undefined) return;
    const inst = untrack(() => {
      const virtualizer = new p.Virtualizer();
      virtualizer.setup(scrollRoot, content!);
      const i = new p.VirtualizedFileDiff(opts as never, virtualizer, { lineHeight, spacing: 0 } as never, pool ?? undefined) as Instance;
      stop = () => virtualizer.cleanUp();
      lastOptions = opts;
      i.hydrate({ fileDiff, fileContainer: host!, lineAnnotations: lineAnnotations as never });
      return i;
    });
    instance = inst;
    return () => {
      inst.cleanUp();
      stop();
      instance = undefined;
    };
  });

  $effect(() => {
    const inst = instance;
    const diff = fileDiff;
    const annotations = lineAnnotations;
    const o = opts;
    if (!inst) return;
    const force = o !== lastOptions;
    lastOptions = o;
    inst.setOptions(o as never);
    inst.render({ forceRender: force, fileDiff: diff, lineAnnotations: annotations as never });
  });

  const slotName = (a: DiffLineAnnotation<unknown>) => instance?.getAnnotationSlotName(a as never) ?? `annotation-${"side" in a ? `${a.side}-` : ""}${a.lineNumber}`;
</script>

<div bind:this={content} data-testid="virtual-diff">
  <diffs-container bind:this={host} class="block">
    {#if renderAnnotation}
      {#each lineAnnotations ?? [] as annotation, i (i)}
        <div slot={slotName(annotation)}>{@render renderAnnotation(annotation)}</div>
      {/each}
    {/if}
  </diffs-container>
</div>
