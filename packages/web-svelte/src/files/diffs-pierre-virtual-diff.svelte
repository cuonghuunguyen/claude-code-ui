<script lang="ts">
  // React: none. PierreFileDiff for a loaded large diff: the library's VirtualizedFileDiff, so only the lines near the view are in the DOM,
  // and a worker pool (pierre-worker.ts) colours them; the main thread draws a plain window. Same props and life cycle as diffs-pierre-file-diff.svelte.
  // Without a pool (no Worker, start failed) the diff is drawn as plain text: the library would otherwise colour the whole diff on the main thread.
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { DiffLineAnnotation, FileDiff, FileDiffMetadata, FileDiffOptions } from "@pierre/diffs";
  import type { WorkerPoolManager } from "@pierre/diffs/worker";
  import { diffWorkerPool } from "@web/pierre-worker.ts";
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
  // The app's diff rows: 20px from lg, 24px below.
  let lineHeight = $state(20);
  $effect(() => {
    const mq = window.matchMedia?.("(min-width: 1024px)");
    if (!mq) return;
    const sync = () => (lineHeight = mq.matches ? 20 : 24);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  });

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
  const opts = $derived(pool === null ? { ...options, tokenizeMaxLength: Math.max(0, lines - 1) } : options);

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
    const h = lineHeight;
    (instance as unknown as { setMetrics(m: unknown): void } | undefined)?.setMetrics({ lineHeight: h, spacing: 0 } as never);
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
  <diffs-container bind:this={host}>
    {#if renderAnnotation}
      {#each lineAnnotations ?? [] as annotation, i (i)}
        <div slot={slotName(annotation)}>{@render renderAnnotation(annotation)}</div>
      {/each}
    {/if}
  </diffs-container>
</div>
