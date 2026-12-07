/**
 * Keeps a virtualized list at its end while its height grows. The virtualizer estimates the height of rows it has not drawn and corrects
 * the estimate as rows are measured (a wrapped line is taller than the estimate), so after End or a scrollbar drag to the bottom the
 * scroll range grows and the view is left short of the last row. A view that was at the end, or that the End key was pressed for (the
 * browser scrolls there smoothly, through positions that are not the end), follows the growth until the user scrolls by wheel, touch,
 * pointer or another key. Any other scroll position is left alone. Returns the cleanup.
 */
export function stickToEnd(root: HTMLElement, content: Element): () => void {
  let atEnd = false;
  // The End key: the end is wanted although the smooth scroll to it has not arrived.
  let wanted = false;
  // The scroll event of our own scroll comes a frame later, when the height may have grown again: it must not end the following.
  let pinned = -1;
  const onScroll = () => {
    if (root.scrollTop === pinned || wanted) return;
    pinned = -1;
    atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
  };
  const leave = () => {
    wanted = false;
    atEnd = false;
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (e.key === "End" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) wanted = true;
    else if (["Home", "PageUp", "PageDown", "ArrowUp", "ArrowDown", " "].includes(e.key)) leave();
  };
  const watch = new ResizeObserver(() => {
    if (!atEnd && !wanted) return;
    root.scrollTo({ top: root.scrollHeight, behavior: "instant" });
    pinned = root.scrollTop;
  });
  const doc = root.ownerDocument;
  root.addEventListener("scroll", onScroll, { passive: true });
  for (const type of ["wheel", "touchstart", "pointerdown"]) root.addEventListener(type, leave, { passive: true });
  doc.addEventListener("keydown", onKey, true);
  watch.observe(content);
  return () => {
    root.removeEventListener("scroll", onScroll);
    for (const type of ["wheel", "touchstart", "pointerdown"]) root.removeEventListener(type, leave);
    doc.removeEventListener("keydown", onKey, true);
    watch.disconnect();
  };
}
