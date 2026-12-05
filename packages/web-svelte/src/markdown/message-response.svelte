<script lang="ts">
  // Assistant markdown (React MessageResponse in components/ai-elements/message.tsx): React Streamdown's pipeline and DOM, rendered by Svelte.
  // Built-in fences: `visualize` (when on), addon fences, shell; placeholders while mermaid or math load; `<details>` cards with a streaming hint.
  import remend from "remend";
  import type { PluggableList } from "unified";
  import type { MarkdownPlugins } from "@web/markdown-plugins";
  import { backslashMathToDollars, markdownNeeds } from "@web/markdown-plugins";
  import { cn } from "@web/lib/utils";
  import { AddonsContext, DetailsStreamingContext, VisualizeContext } from "@/lib/context";
  import { dark } from "@/lib/runes/theme.svelte";
  import MarkdownBlock from "./markdown-block.svelte";
  import MarkdownPlaceholders from "./markdown-placeholders.svelte";
  import MathPlaceholderParagraph from "./math-placeholder-paragraph.svelte";
  import ShellFence, { SHELL_LANGUAGES } from "./shell-fence.svelte";
  import VisualizeFence from "./visualize-fence.svelte";
  import { addonFenceRenderers } from "./addon-renderers";
  import { isCodeFenceIncomplete, parseMarkdownIntoBlocks } from "./blocks";
  import { MarkdownRenderContext, type Components, type Controls, type FenceProps, type FenceRenderer, type NodeProps } from "./context";
  import { DETAILS_COMPONENTS, hasUnclosedDetails } from "./details";
  import { ROOT } from "./elements";
  import { markdownPlugins } from "./markdown-plugins.svelte";
  import { DEFAULT_REHYPE, DEFAULT_REMARK, rehypeList, remarkList } from "./pipeline";
  import type { Component } from "svelte";

  type Props = {
    /** The markdown text (React: the `children` string). */
    children?: string;
    class?: string;
    mode?: "streaming" | "static";
    isAnimating?: boolean;
    parseIncompleteMarkdown?: boolean;
    components?: Components;
    remarkPlugins?: PluggableList;
    rehypePlugins?: PluggableList;
    /** Replaces the loaded plugins and the built-in renderers (UserMarkdown passes its own). */
    plugins?: Partial<MarkdownPlugins> & { renderers?: FenceRenderer[] };
    controls?: Controls;
    /** Cap of a table box in px; 0 shows the table full height (the Files preview). */
    tableMaxHeight?: number;
  };
  let { children: text = "", class: className, mode = "streaming", isAnimating = false, parseIncompleteMarkdown = true, components, remarkPlugins, rehypePlugins, plugins, controls = true, tableMaxHeight = 300 }: Props = $props();

  // Fences an addon draws (GH-516): its renderer is checked before mermaid and the code plugin. The built-in `visualize` renderer (GH-690) goes first.
  const addons = AddonsContext.get();
  const visualizeOn = VisualizeContext.get();
  // Mermaid draws with its own palette: without the dark theme its lines vanish on a dark background.
  const isDark = dark();
  const mermaid = $derived({ config: { theme: isDark.current ? ("dark" as const) : ("default" as const) } });
  // katex, mermaid and shiki load only for a text that has math, a mermaid fence or a code fence (markdown-plugins.ts).
  const loaded = $derived(markdownPlugins(text));
  // While a plugin loads, its block reserves about the height of the final render (GH-790), so the content below does not jump.
  const needs = $derived(markdownNeeds(text));
  const waitMermaid = $derived(needs.mermaid && !loaded.mermaid);
  const waitMath = $derived(needs.math && !loaded.math);
  const addonRenderers = $derived(addonFenceRenderers(addons));
  const renderers = $derived<FenceRenderer[]>([
    ...(visualizeOn.current ? [{ language: ["visualize"], component: VisualizeFence as Component<FenceProps> }] : []),
    ...addonRenderers,
    { language: SHELL_LANGUAGES, component: ShellFence as Component<FenceProps> },
    ...(waitMermaid ? [{ language: ["mermaid"], component: MarkdownPlaceholders as Component<FenceProps> }] : []),
  ]);
  const used = $derived(plugins ?? (renderers.length ? { ...loaded, renderers } : loaded));
  const comps = $derived<Components>({ ...DETAILS_COMPONENTS, ...(waitMath && { p: MathPlaceholderParagraph as Component<NodeProps> }), ...components });
  const unclosedDetails = $derived(isAnimating && hasUnclosedDetails(text));
  DetailsStreamingContext.set({
    get current() {
      return unclosedDetails;
    },
  });
  MarkdownRenderContext.set({
    get components() {
      return comps;
    },
    get plugins() {
      return used;
    },
    get controls() {
      return controls;
    },
    get isAnimating() {
      return isAnimating;
    },
    get mode() {
      return mode;
    },
    get mermaid() {
      return mermaid;
    },
    lineNumbers: true,
    codeBlockMaxHeight: 400,
    get tableMaxHeight() {
      return tableMaxHeight;
    },
  });

  // While the math plugin loads a `\[ \]` block is a `$$` block, so the placeholder paragraph reserves its height.
  const source = $derived(waitMath ? backslashMathToDollars(text) : text);
  const processed = $derived(mode === "streaming" && parseIncompleteMarkdown ? remend(source) : source);
  const blocks = $derived(mode === "static" ? [processed] : parseMarkdownIntoBlocks(processed));
  // Stable lists while the plugins stay: the parser is cached per pair.
  const remark = $derived(remarkList(remarkPlugins ?? DEFAULT_REMARK, used));
  const rehype = $derived(rehypeList(rehypePlugins ?? DEFAULT_REHYPE, used));
</script>

<div class={cn(ROOT, "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0", className)}>
  {#each blocks as block, i (i)}
    <MarkdownBlock content={block} {remark} {rehype} isIncomplete={isAnimating && i === blocks.length - 1 && isCodeFenceIncomplete(block)} />
  {/each}
</div>
