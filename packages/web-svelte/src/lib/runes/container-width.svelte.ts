// Replaces useContainerWidth (lib/use-container-width.ts).
/**
 * The content width of the element, kept current with a ResizeObserver. Undefined until measured, without ResizeObserver
 * and while the element is hidden (0 wide): callers treat that as wide.
 */
export function containerWidth(el: () => HTMLElement | null | undefined): { readonly current: number | undefined } {
  let width = $state<number>();
  $effect(() => {
    const node = el();
    if (!node) return;
    if (node.clientWidth) width = node.clientWidth;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries.at(-1)?.contentRect.width;
      if (w) width = w;
    });
    ro.observe(node);
    return () => ro.disconnect();
  });
  return {
    get current() {
      return width;
    },
  };
}
