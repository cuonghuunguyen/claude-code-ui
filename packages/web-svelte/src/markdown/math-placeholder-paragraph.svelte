<script lang="ts">
  // The `p` of a text while the math plugin loads (GH-790): a paragraph that starts with a `$$` block keeps the room of a display formula.
  import type { NodeProps } from "./context";
  import { isElement, pKids } from "./hast";

  let { node, children, class: className, ...rest }: NodeProps & { class?: string } = $props();
  // As Streamdown's own `p`: an image-only paragraph goes out of the <p> (its wrapper is a <div>, invalid inside a <p>).
  const bare = $derived.by(() => {
    const k = pKids(node.children).filter((c) => !(c.type === "text" && !c.value.trim()));
    return k.length === 1 && isElement(k[0]) && (k[0].tagName === "img" || (k[0].tagName === "code" && rest["data-block"] !== undefined));
  });
  const block = $derived(node.children[0]?.type === "text" && /^\s*\$\$/.test(node.children[0].value));
  const cls = $derived([className, block && "min-h-14"].filter(Boolean).join(" ") || undefined);
</script>

{#if bare}
  {@render children?.()}
{:else}
  <p {...rest} class={cls}>{@render children?.()}</p>
{/if}
