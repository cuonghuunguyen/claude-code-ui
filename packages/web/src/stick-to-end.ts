/**
 * Keeps a virtualized list at its end while its height grows. The virtualizer estimates the height of rows it has not drawn and corrects
 * the estimate as rows are measured (a wrapped line is taller than the estimate), so after End or a scrollbar drag to the bottom the
 * scroll range grows and the view is left short of the last row. A view that was at the end, or that the End key was pressed for (the
 * browser scrolls there smoothly, through positions that are not the end), follows the growth until the user scrolls up, or presses, wheels, touches or
 * uses another navigation key anywhere. Any other scroll position is left alone. Returns the cleanup.
 */
export function stickToEnd(root: HTMLElement, content: Element): () => void {
  let atEnd = false;
  // The End key: the end is wanted although the smooth scroll to it has not arrived.
  let wanted = false;
  // The last wheel, press or key was on this box: the End key then scrolls it, also when the focus is on the page body.
  let active = false;
  let lastTop = root.scrollTop;
  // The scroll event of our own scroll comes a frame later, when the height may have grown again: it must not end the following.
  let pinned = -1;
  const onScroll = () => {
    const top = root.scrollTop;
    // The smooth scroll to the end and the growth only move down.
    if (wanted && top < lastTop && top !== pinned) leave();
    lastTop = top;
    if (top === pinned || wanted) return;
    pinned = -1;
    atEnd = top + root.clientHeight >= root.scrollHeight - 2;
  };
  function leave() {
    wanted = false;
    atEnd = false;
  }
  const point = (e: Event) => {
    active = root.contains(e.target as Node | null);
    leave();
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    const here = root.contains(t) || (active && (t === root.ownerDocument.body || t === root.ownerDocument.documentElement));
    if (!here) return;
    if (e.key === "End" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) wanted = true;
    else if (["Home", "PageUp", "PageDown", "ArrowUp", "ArrowDown", " "].includes(e.key)) leave();
  };
  const watch = new ResizeObserver(() => {
    if (!atEnd && !wanted) return;
    root.scrollTo({ top: root.scrollHeight, behavior: "instant" });
    pinned = root.scrollTop;
  });
  const doc = root.ownerDocument;
  const own = ["wheel", "touchstart", "pointerdown"];
  root.addEventListener("scroll", onScroll, { passive: true });
  for (const type of own) doc.addEventListener(type, point, { capture: true, passive: true });
  doc.addEventListener("keydown", onKey, true);
  watch.observe(content);
  return () => {
    root.removeEventListener("scroll", onScroll);
    for (const type of own) doc.removeEventListener(type, point, true);
    doc.removeEventListener("keydown", onKey, true);
    watch.disconnect();
  };
}
