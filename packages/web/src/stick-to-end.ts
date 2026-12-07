/**
 * Keeps a virtualized list at its end (or its start) while its height changes. The virtualizer estimates the height of rows it has not
 * drawn and corrects the estimate as rows are measured (a wrapped line is taller than the estimate), so after End or a scrollbar drag to
 * the bottom the scroll range grows and the view is left short of the last row; rows measured above the view move it off the first row
 * after Home. The view follows the change while it is at the end, or while the End key (or a drag of the scrollbar thumb to the bottom
 * edge) or the Home key asked for it: the browser scrolls there smoothly, through positions that are not the goal. The following ends
 * when the user scrolls the other way, or presses, wheels, touches or uses another navigation key anywhere. Any other scroll position is
 * left alone. Returns the cleanup.
 */
export function stickToEnd(root: HTMLElement, content: Element): () => void {
  let atEnd = false;
  // A key or a thumb drag asked for the end or the start, which the smooth scroll has not reached.
  let goal: "end" | "start" | undefined;
  // The last wheel, press or key was on this box: End and Home then scroll it, also when the focus is on the page body.
  let active = false;
  let lastTop = root.scrollTop;
  // The scroll event of our own scroll comes a frame later, when the height may have grown again: it must not end the following.
  let pinned = -1;
  // A press on the scrollbar of this box (the thumb is dragged): where it began.
  let drag: { y: number } | undefined;
  function leave() {
    goal = undefined;
    atEnd = false;
  }
  const onScroll = () => {
    const top = root.scrollTop;
    // The smooth scroll to a goal and the growth only move toward it.
    if (goal && top !== pinned && (goal === "end" ? top < lastTop : top > lastTop)) leave();
    lastTop = top;
    if (top === pinned || goal) return;
    pinned = -1;
    atEnd = top + root.clientHeight >= root.scrollHeight - 2;
  };
  const press = (e: Event) => {
    active = root.contains(e.target as Node | null);
    leave();
    const p = e as PointerEvent;
    drag = e.type === "pointerdown" && e.target === root && p.offsetX >= root.clientWidth ? { y: p.clientY } : undefined;
  };
  const wheel = (e: Event) => {
    active = root.contains(e.target as Node | null);
    leave();
    drag = undefined;
  };
  const release = (e: PointerEvent) => {
    const d = drag;
    drag = undefined;
    // The thumb was dragged to the bottom edge of the box (or past it): the end is wanted, the range grows under the thumb.
    // A native thumb drag sends no pointer move: the distance is from the press to the release.
    if (d && Math.abs(e.clientY - d.y) > 3 && e.clientY >= root.getBoundingClientRect().bottom - 24) goal = "end";
    if (goal) watchTick();
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    const here = root.contains(t) || (active && (t === root.ownerDocument.body || t === root.ownerDocument.documentElement));
    if (!here) return;
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (e.key === "End" && plain) goal = "end";
    else if (e.key === "Home" && plain) goal = "start";
    else if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", " "].includes(e.key)) leave();
  };
  function watchTick() {
    root.scrollTo({ top: goal === "start" ? 0 : root.scrollHeight, behavior: "instant" });
    pinned = root.scrollTop;
  }
  const watch = new ResizeObserver(() => {
    if (goal || atEnd) watchTick();
  });
  const doc = root.ownerDocument;
  root.addEventListener("scroll", onScroll, { passive: true });
  doc.addEventListener("pointerdown", press, { capture: true, passive: true });
  doc.addEventListener("pointerup", release, { capture: true, passive: true });
  for (const type of ["wheel", "touchstart"]) doc.addEventListener(type, wheel, { capture: true, passive: true });
  doc.addEventListener("keydown", onKey, true);
  watch.observe(content);
  return () => {
    root.removeEventListener("scroll", onScroll);
    doc.removeEventListener("pointerdown", press, true);
    doc.removeEventListener("pointerup", release, true);
    for (const type of ["wheel", "touchstart"]) doc.removeEventListener(type, wheel, true);
    doc.removeEventListener("keydown", onKey, true);
    watch.disconnect();
  };
}
