<script lang="ts">
  // React: PierreFileDiff = lazy @pierre/diffs/react FileDiff. The library's own FileDiff on a `diffs-container` element, as its React wrapper drives it:
  // created when the library has loaded, then every change of options, diff or annotations renders it again. Annotations are slotted children.
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import type { DiffLineAnnotation, FileDiff, FileDiffMetadata, FileDiffOptions } from "@pierre/diffs";
  import { pierre } from "./diffs-pierre.svelte.ts";

  interface Props {
    fileDiff: FileDiffMetadata;
    options?: FileDiffOptions<undefined, undefined>;
    lineAnnotations?: DiffLineAnnotation<unknown>[];
    /** React `renderAnnotation(a)`. */
    renderAnnotation?: Snippet<[DiffLineAnnotation<unknown>]>;
    class?: string;
  }

  let { fileDiff, options, lineAnnotations, renderAnnotation, class: className }: Props = $props();
  // The component's generics are not tracked here: annotations carry no typed metadata in the app.
  type Instance = FileDiff<any, any>;
  const lib = pierre();
  let host = $state<HTMLElement>();
  let instance = $state.raw<Instance>();
  let lastOptions: unknown;

  $effect(() => {
    const p = lib.current;
    if (!p || !host) return;
    const inst = untrack(() => {
      const i = new p.FileDiff(options as never, undefined, true) as Instance;
      lastOptions = options;
      i.hydrate({ fileDiff, fileContainer: host!, lineAnnotations: lineAnnotations as never });
      return i;
    });
    instance = inst;
    return () => {
      inst.cleanUp();
      instance = undefined;
    };
  });

  $effect(() => {
    const inst = instance;
    const diff = fileDiff;
    const annotations = lineAnnotations;
    const opts = options;
    if (!inst) return;
    const force = opts !== undefined && opts !== lastOptions;
    lastOptions = opts;
    inst.setOptions(opts as never);
    inst.render({ forceRender: force, fileDiff: diff, lineAnnotations: annotations as never });
  });

  const slotName = (a: DiffLineAnnotation<unknown>) => instance?.getAnnotationSlotName(a as never) ?? `annotation-${"side" in a ? `${a.side}-` : ""}${a.lineNumber}`;
</script>

<diffs-container bind:this={host} class={className}>
  {#if renderAnnotation}
    {#each lineAnnotations ?? [] as annotation, i (i)}
      <div slot={slotName(annotation)}>{@render renderAnnotation(annotation)}</div>
    {/each}
  {/if}
</diffs-container>
