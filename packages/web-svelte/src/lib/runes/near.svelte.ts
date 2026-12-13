// Replaces useNear (lib/use-near.ts). One shared observer per margin.
const shared = new Map<string, { io: IntersectionObserver; subs: Map<Element, (near: boolean) => void> }>();

function observe(el: Element, margin: string, cb: (near: boolean) => void) {
  let s = shared.get(margin);
  if (!s) {
    const subs = new Map<Element, (near: boolean) => void>();
    s = { io: new IntersectionObserver((entries) => entries.forEach((e) => subs.get(e.target)?.(e.isIntersecting)), { rootMargin: margin }), subs };
    shared.set(margin, s);
  }
  const mine = s;
  mine.subs.set(el, cb);
  mine.io.observe(el);
  return () => {
    mine.subs.delete(el);
    mine.io.unobserve(el);
    if (!mine.subs.size) (mine.io.disconnect(), shared.delete(margin));
  };
}

/** True while the element is within `margin` of the viewport. False until the observer says so, and always where there is no IntersectionObserver (a test DOM). */
export function near(el: () => Element | null | undefined, margin: () => string = () => "800px"): { readonly current: boolean } {
  let isNear = $state(false);
  $effect(() => {
    const node = el();
    const m = margin();
    if (!node || typeof IntersectionObserver === "undefined") return;
    return observe(node, m, (v) => (isNear = v));
  });
  return {
    get current() {
      return isNear;
    },
  };
}
