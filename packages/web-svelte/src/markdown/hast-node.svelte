<script lang="ts">
  // One hast node as React Streamdown draws it: a `components` override first, then Streamdown's default for the tag, else the plain element.
  import type { Element } from "hast";
  import { cn } from "@web/lib/utils";
  import Self from "./hast-node.svelte";
  import SdCode from "./sd-code.svelte";
  import SdImage from "./sd-image.svelte";
  import SdLink from "./sd-link.svelte";
  import SdTable from "./sd-table.svelte";
  import { MarkdownRenderContext } from "./context";
  import { INLINE_CODE, SIMPLE, STRONG } from "./elements";
  import { attrsOf, childrenOf, classOf, FOREIGN, isElement, liKids, outerHtml, pKids, VOID, type HastNode } from "./hast";

  /** `block`: a `code` inside a `pre` (React Streamdown marks it `data-block`). */
  let { node, block = false }: { node: HastNode; block?: boolean } = $props();
  const r = MarkdownRenderContext.get();

  const el = $derived(node.type === "element" ? node : undefined);
  const tag = $derived(el?.tagName ?? "");
  const override = $derived(el ? (tag === "code" && !block && r.components.inlineCode) || r.components[tag] : undefined);
  const attrs = $derived(el ? attrsOf(el) : {});
  // A paragraph holding only an image is not drawn (the image wrapper is a <div>).
  const bareP = $derived(tag === "p" && el && !override && (() => {
    const k = pKids(el.children);
    return k.length === 1 && isElement(k[0], "img");
  })());
  // A list item holding only a paragraph draws the paragraph's children.
  const liInner = $derived.by(() => {
    // React Streamdown checks for its own `p` component: with a `p` override the paragraph stays.
    if (tag !== "li" || !el || r.components.p) return undefined;
    const k = liKids(el.children);
    return k.length === 1 && isElement(k[0], "p") ? k[0] : undefined;
  });
</script>

{#snippet kids(of: Element, inPre = false)}
  {#each childrenOf(of) as child, i (i)}<Self node={child} block={inPre && isElement(child, "code")} />{/each}
{/snippet}

{#if node.type === "root"}
  {#each childrenOf(node) as child, i (i)}<Self node={child} />{/each}
{:else if node.type === "text"}
  {node.value}
{:else if el}
  {#if override}
    {@const Override = override}
    <Override node={el} {...attrs} {...block ? { "data-block": "true" } : {}} children={el.children.length ? childSnippet : undefined} />
  {:else if FOREIGN.has(tag)}
    {@html outerHtml(el)}
  {:else if tag === "pre"}
    {@render kids(el, true)}
  {:else if tag === "code"}
    {#if block}
      <SdCode node={el} />
    {:else}
      <code {...attrs} class={cn(INLINE_CODE, classOf(el))} data-streamdown="inline-code">{@render kids(el)}</code>
    {/if}
  {:else if tag === "a"}
    <SdLink node={el} {attrs}>{@render kids(el)}</SdLink>
  {:else if tag === "img"}
    <SdImage node={el} {attrs} />
  {:else if tag === "table"}
    <SdTable node={el} {attrs}>{@render kids(el)}</SdTable>
  {:else if tag === "strong"}
    <span {...attrs} class={cn(STRONG, classOf(el))} data-streamdown="strong">{@render kids(el)}</span>
  {:else if bareP}
    {@render kids(el)}
  {:else if liInner}
    <li {...attrs} class={cn(SIMPLE.li[0], classOf(el))} data-streamdown="list-item">{@render kids(liInner)}</li>
  {:else if SIMPLE[tag]}
    {@const [base, name] = SIMPLE[tag]}
    {#if VOID.has(tag)}
      <svelte:element this={tag} {...attrs} class={cn(base, classOf(el))} data-streamdown={name} />
    {:else}
      <svelte:element this={tag} {...attrs} class={cn(base, classOf(el))} data-streamdown={name}>{@render kids(el)}</svelte:element>
    {/if}
  {:else if VOID.has(tag)}
    <svelte:element this={tag} {...attrs} />
  {:else}
    <svelte:element this={tag} {...attrs}>{@render kids(el)}</svelte:element>
  {/if}
{/if}

{#snippet childSnippet()}
  {#if el}{@render kids(el, tag === "pre")}{/if}
{/snippet}
