<!-- Port of React streamdown 2.7 (Apache-2.0, Copyright Vercel, Inc.). Modified: Svelte instead of React. See THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  // A fenced code block (React Streamdown `MarkdownCode`, block branch): a fence renderer for its language first, then mermaid, else the code block.
  import type { Element } from "hast";
  import SdCodeBlock from "./sd-code-block.svelte";
  import { BlockIncompleteContext, buttonOn, kindOn, MarkdownRenderContext } from "./context";
  import { classOf, textOf } from "./hast";

  let { node }: { node: Element } = $props();
  const r = MarkdownRenderContext.get();
  const incomplete = BlockIncompleteContext.get();

  const language = $derived(classOf(node)?.match(/language-([^\s]+)/)?.[1] ?? "");
  const meta = $derived(typeof node.properties?.metastring === "string" ? node.properties.metastring : undefined);
  const code = $derived(textOf(node));
  const renderer = $derived(language ? r.plugins.renderers?.find((x) => (Array.isArray(x.language) ? x.language.includes(language) : x.language === language)) : undefined);
  const startLine = $derived.by(() => {
    const n = meta?.match(/startLine=(\d+)/) ? Number.parseInt(meta.match(/startLine=(\d+)/)![1], 10) : undefined;
    return n !== undefined && n >= 1 ? n : undefined;
  });
  const lineNumbers = $derived(!(meta && /\bnoLineNumbers\b/.test(meta)) && r.lineNumbers !== false);
</script>

{#if renderer}
  {@const Renderer = renderer.component}
  <Renderer {code} isIncomplete={incomplete.current} {language} {meta} />
{:else if language === "mermaid" && r.plugins.mermaid}
  {#await import("./sd-mermaid.svelte") then m}
    {@const SdMermaid = m.default}
    <SdMermaid chart={code} />
  {/await}
{:else}
  <SdCodeBlock class={classOf(node)} {code} {language} isIncomplete={incomplete.current} {lineNumbers} {startLine} actions={kindOn(r.controls, "code")} download={buttonOn(r.controls, "code", "download")} copy={buttonOn(r.controls, "code", "copy")} />
{/if}
