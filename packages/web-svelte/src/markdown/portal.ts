/** Svelte action: the element lives in `document.body` (React `createPortal(…, document.body)`). */
export function portal(node: HTMLElement) {
  document.body.appendChild(node);
  return { destroy: () => node.remove() };
}
