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
  // A press in this box: where it began (a drag of the scrollbar thumb is one; the scrollbar is overlaid on some platforms, so the press is not told apart by its place).
  let drag: { y: number; top: number } | undefined;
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
    drag = e.type === "pointerdown" && active && p.button === 0 ? { y: p.clientY, top: root.scrollTop } : undefined;
  };
  const wheel = (e: Event) => {
    active = root.contains(e.target as Node | null);
    leave();
    drag = undefined;
  };
  // A native thumb drag sends no pointer move after its press (Chromium); a text selection drag, a pen or a touch does: those are not thumb drags.
  const move = () => {
    drag = undefined;
  };
  const release = (e: PointerEvent) => {
    const d = drag;
    drag = undefined;
    // Dragged down to the bottom edge of the box (or past it) and the view moved by screens: the thumb went to the bottom of its track, so the
    // end is wanted while the range grows under the thumb. A native thumb drag sends no pointer move: the distance is from the press to the release.
    if (d && e.clientY - d.y > 3 && e.clientY >= root.getBoundingClientRect().bottom - 24 && root.scrollTop - d.top > 2 * root.clientHeight) goal = "end";
    if (goal) watchTick();
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    // The focus is in the box, or on an element around it (the page body, the diff's own wrapper after a click in it) where the browser has nothing to scroll.
    const inside = root.contains(t);
    const around = !inside && active && !!t?.contains(root);
    if (!inside && !around) return;
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    // Cmd+Down and Cmd+Up are macOS's End and Home.
    const mac = e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey;
    const asked = (e.key === "End" && plain) || (e.key === "ArrowDown" && mac) ? "end" : (e.key === "Home" && plain) || (e.key === "ArrowUp" && mac) ? "start" : undefined;
    if (asked) goal = asked;
    else if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", " "].includes(e.key)) leave();
    if (asked && around) {
      e.preventDefault();
      watchTick();
    }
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
  doc.addEventListener("pointermove", move, { capture: true, passive: true });
  doc.addEventListener("pointerup", release, { capture: true, passive: true });
  for (const type of ["wheel", "touchstart"]) doc.addEventListener(type, wheel, { capture: true, passive: true });
  doc.addEventListener("keydown", onKey, true);
  watch.observe(content);
  return () => {
    root.removeEventListener("scroll", onScroll);
    doc.removeEventListener("pointerdown", press, true);
    doc.removeEventListener("pointermove", move, true);
    doc.removeEventListener("pointerup", release, true);
    for (const type of ["wheel", "touchstart"]) doc.removeEventListener(type, wheel, true);
    doc.removeEventListener("keydown", onKey, true);
    watch.disconnect();
  };
}
