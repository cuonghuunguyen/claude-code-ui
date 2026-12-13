// bits-ui floating layer uses `shift({ crossAxis: false })`, so a popup placed beside its anchor can overflow the viewport on the cross axis (Base UI clamps both axes).
// This action keeps the positioner inside the viewport with the individual CSS `translate` property, which does not conflict with the `transform` Floating UI writes.

/** Svelte action for the Positioner element: clamp it into the viewport, `padding` px from each edge. */
export function clampToViewport(node: HTMLElement, padding = 0) {
  let pad = padding;
  let last = "";
  const apply = () => {
    const transform = node.style.transform;
    // Not positioned yet (bits-ui parks the element off page while measuring) or nothing changed since the last pass.
    // Svelte rewrites the whole style attribute on an update and drops our `translate`, so the key holds both.
    if (!transform || transform.includes("-200%") || `${transform}|${node.style.translate}` === last) return;
    node.style.translate = "";
    const r = node.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let dx = 0;
    let dy = 0;
    if (r.width <= vw - 2 * pad) dx = r.left < pad ? pad - r.left : r.right > vw - pad ? vw - pad - r.right : 0;
    if (r.height <= vh - 2 * pad) dy = r.top < pad ? pad - r.top : r.bottom > vh - pad ? vh - pad - r.bottom : 0;
    // Whole pixels, like Floating UI's own rounded position.
    dx = Math.round(r.left + dx) - r.left;
    dy = Math.round(r.top + dy) - r.top;
    if (dx || dy) node.style.translate = `${dx}px ${dy}px`;
    last = `${transform}|${node.style.translate}`;
  };
  const observer = new MutationObserver(apply);
  observer.observe(node, { attributes: true, attributeFilter: ["style"] });
  apply();
  return {
    update(next = 0) {
      pad = next;
      last = "";
      apply();
    },
    destroy: () => observer.disconnect(),
  };
}
