/**
 * False until a frame after `when()` first returned true, then true for the component's life.
 * For content that is not on screen (a hidden tab, the closed phone drawer): it mounts in its own task after the visible content painted,
 * not in the same commit (the cached page load drew every open tab and the whole session list in one long task).
 */
export function afterFrame(when: () => boolean): { readonly current: boolean } {
  let ready = $state(false);
  let pending = false;
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    if (ready || pending || !when()) return;
    pending = true;
    const done = () => (timer = setTimeout(() => (ready = true)));
    if (typeof requestAnimationFrame === "function") raf = requestAnimationFrame(done);
    else done();
  });
  $effect(
    () => () => {
      if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
      clearTimeout(timer);
    },
  );
  return {
    get current() {
      return ready;
    },
  };
}
