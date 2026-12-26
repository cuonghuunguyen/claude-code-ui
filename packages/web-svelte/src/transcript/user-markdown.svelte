<script lang="ts" module>
  // The painter and its language list (30 KB) are not in the entry chunk: they load with the code plugin (markdown-plugins.ts).
  const painter = lazyModule(() => import("@web/user-code-paint.ts"));
</script>

<script lang="ts">
  import { AddonsContext } from "@/lib/context";
  import { addonFenceRenderers } from "@/markdown/addon-renderers";
  import { markdownPlugins } from "@/markdown/markdown-plugins.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import { lazyModule } from "@/lib/runes/lazy-module.svelte";
  import { keyOf, USER_REHYPE_PLUGINS, USER_REMARK_PLUGINS, userCodeFor } from "./user-markdown.ts";

  interface Props {
    text: string;
  }

  let { text }: Props = $props();
  let root = $state<HTMLDivElement>();

  /** Watched blocks of this message and the key (language and code) each was watched for. */
  const watched = new Map<HTMLElement, string>();
  let queued = false;
  // The message's plain blocks whose code was deferred (by language and code: two equal blocks are both watched; a block
  // whose code changed is watched again).
  const scan = () => {
    queued = false;
    // Not loaded yet: the effect below scans again once it is.
    const paint = painter.current;
    if (!root || !paint) return;
    const { codeOf, unwatchBlock, watchBlock } = paint;
    for (const el of watched.keys()) if (!root.contains(el)) (unwatchBlock(el), watched.delete(el));
    for (const el of root.querySelectorAll<HTMLElement>('[data-streamdown="code-block"]')) {
      const lines = el.querySelector("code");
      const key = lines && keyOf({ language: el.dataset.language ?? "", code: codeOf(lines) });
      if (watched.get(el) === key) continue;
      if (watched.has(el)) (unwatchBlock(el), watched.delete(el));
      if (!key || !deferred.has(key)) continue;
      watched.set(el, key);
      watchBlock(el);
    }
  };
  const unwatchAll = () => {
    for (const el of watched.keys()) painter.current?.unwatchBlock(el);
    watched.clear();
  };
  const deferred = new Set<string>();
  const onDeferred = () => queued || ((queued = true), queueMicrotask(scan));

  const addons = AddonsContext.get();
  const renderers = $derived(addonFenceRenderers(addons));
  // The code plugin (shiki) loads when the text has a fence; until then the blocks are plain.
  const loaded = $derived(markdownPlugins(text));
  const codePlugin = $derived(loaded.code && userCodeFor(loaded.code, deferred, onDeferred));
  const plugins = $derived({ ...loaded, ...(codePlugin && { code: codePlugin }), ...(renderers.length && { renderers }) });
  $effect(() => {
    if (!codePlugin) return;
    scan();
    return unwatchAll;
  });
</script>

<!-- A user message's text as markdown, through the same renderer as assistant text (code beyond the first 1200 characters painted when idle). -->
<div bind:this={root} class="contents">
  <MessageResponse mode="static" {plugins} remarkPlugins={USER_REMARK_PLUGINS} rehypePlugins={USER_REHYPE_PLUGINS} children={text} />
</div>
