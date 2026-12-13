// Svelte 5 port of `use-stick-to-bottom` (StackBlitz, MIT): same spring, thresholds (70 px near-bottom, 350 ms retained animation), escape and resize rules.
// Usage: `const stb = createStickToBottom({ initial: "smooth", resize: "smooth" })`, `<div {@attach stb.scrollRef}><div {@attach stb.contentRef}>…`, read `stb.isAtBottom`, call `stb.scrollToBottom()`.

type SpringAnimation = { damping?: number; stiffness?: number; mass?: number };
export type Animation = ScrollBehavior | "instant" | SpringAnimation;
type ResolvedAnimation = "instant" | Required<SpringAnimation>;

export interface StickToBottomOptions extends SpringAnimation {
  resize?: Animation;
  initial?: Animation | boolean;
  targetScrollTop?: (target: number, elements: { scrollElement: HTMLElement; contentElement: HTMLElement }) => number;
}

export interface ScrollToBottomOptions {
  animation?: Animation;
  wait?: boolean | number;
  ignoreEscapes?: boolean;
  preserveScrollPosition?: boolean;
  duration?: number | Promise<void>;
}

const DEFAULT_SPRING: Required<SpringAnimation> = { damping: 0.7, stiffness: 0.05, mass: 1.25 };
/** Within this many px of the bottom counts as "near bottom". */
export const STICK_TO_BOTTOM_OFFSET_PX = 70;
const SIXTY_FPS_INTERVAL_MS = 1000 / 60;
const RETAIN_ANIMATION_DURATION_MS = 350;

let mouseDown = false;
if (typeof document !== "undefined") {
  document.addEventListener("mousedown", () => (mouseDown = true));
  document.addEventListener("mouseup", () => (mouseDown = false));
  document.addEventListener("click", () => (mouseDown = false));
}

function mergeAnimations(...animations: (Animation | boolean | undefined)[]): ResolvedAnimation {
  const result = { ...DEFAULT_SPRING };
  let instant = false;
  for (const animation of animations) {
    if (animation === "instant") {
      instant = true;
      continue;
    }
    if (typeof animation !== "object" || animation === null) continue;
    instant = false;
    result.damping = animation.damping ?? result.damping;
    result.stiffness = animation.stiffness ?? result.stiffness;
    result.mass = animation.mass ?? result.mass;
  }
  return instant ? "instant" : result;
}

interface Anim {
  behavior: ResolvedAnimation;
  promise: Promise<boolean>;
  ignoreEscapes: boolean;
}

export function createStickToBottom(getOptions: () => StickToBottomOptions = () => ({})) {
  const options = () => getOptions();
  let escapedFromLock = $state(false);
  let isAtBottomState = $state(options().initial !== false);
  let isNearBottomState = $state(false);

  let scrollEl: HTMLElement | null = null;
  let contentEl: HTMLElement | null = null;

  const setIsAtBottom = (v: boolean) => {
    st.isAtBottom = v;
    isAtBottomState = v;
  };
  const setEscaped = (v: boolean) => {
    st.escapedFromLock = v;
    escapedFromLock = v;
  };

  const isSelecting = () => {
    if (!mouseDown) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return false;
    const range = selection.getRangeAt(0);
    return range.commonAncestorContainer.contains(scrollEl) || !!scrollEl?.contains(range.commonAncestorContainer);
  };

  let lastCalculation: { targetScrollTop: number; calculatedScrollTop: number } | undefined;
  const st = {
    escapedFromLock: false,
    isAtBottom: options().initial !== false,
    resizeDifference: 0,
    accumulated: 0,
    velocity: 0,
    lastTick: undefined as number | undefined,
    lastScrollTop: undefined as number | undefined,
    ignoreScrollToTop: undefined as number | undefined,
    animation: undefined as Anim | undefined,
    resizeObserver: undefined as ResizeObserver | undefined,
    get scrollTop() {
      return scrollEl?.scrollTop ?? 0;
    },
    set scrollTop(value: number) {
      if (!scrollEl) return;
      // Override CSS scroll-behavior so programmatic assignments take effect immediately.
      const { scrollBehavior } = getComputedStyle(scrollEl);
      if (scrollBehavior !== "auto") scrollEl.style.scrollBehavior = "auto";
      scrollEl.scrollTop = value;
      st.ignoreScrollToTop = scrollEl.scrollTop;
      if (scrollBehavior !== "auto") scrollEl.style.scrollBehavior = scrollBehavior;
    },
    get targetScrollTop() {
      if (!scrollEl || !contentEl) return 0;
      return scrollEl.scrollHeight - 1 - scrollEl.clientHeight;
    },
    get calculatedTargetScrollTop() {
      if (!scrollEl || !contentEl) return 0;
      const target = this.targetScrollTop;
      const custom = options().targetScrollTop;
      if (!custom) return target;
      if (lastCalculation?.targetScrollTop === target) return lastCalculation.calculatedScrollTop;
      const calculated = Math.max(Math.min(custom(target, { scrollElement: scrollEl, contentElement: contentEl }), target), 0);
      lastCalculation = { targetScrollTop: target, calculatedScrollTop: calculated };
      requestAnimationFrame(() => (lastCalculation = undefined));
      return calculated;
    },
    get scrollDifference() {
      return this.calculatedTargetScrollTop - this.scrollTop;
    },
    get isNearBottom() {
      return this.scrollDifference <= STICK_TO_BOTTOM_OFFSET_PX;
    },
  };

  const scrollToBottom = (scrollOptions: ScrollToBottomOptions | Animation = {}): Promise<boolean> => {
    const opts: ScrollToBottomOptions = typeof scrollOptions === "string" || (typeof scrollOptions === "object" && ("damping" in scrollOptions || "stiffness" in scrollOptions || "mass" in scrollOptions)) ? { animation: scrollOptions as Animation } : (scrollOptions as ScrollToBottomOptions);
    if (!opts.preserveScrollPosition) setIsAtBottom(true);

    const waitElapsed = Date.now() + (Number(opts.wait) || 0);
    const behavior = mergeAnimations(options(), opts.animation);
    const { ignoreEscapes = false } = opts;
    let durationElapsed: number | undefined;
    let startTarget = st.calculatedTargetScrollTop;

    if (opts.duration instanceof Promise) {
      opts.duration.finally(() => {
        durationElapsed = Date.now();
      });
    } else {
      durationElapsed = waitElapsed + (opts.duration ?? 0);
    }

    const next = async (): Promise<boolean> => {
      const promise: Promise<boolean> = new Promise<number>(requestAnimationFrame).then((): boolean | Promise<boolean> => {
        if (!st.isAtBottom) {
          st.animation = undefined;
          return false;
        }
        const { scrollTop } = st;
        const tick = performance.now();
        const tickDelta = (tick - (st.lastTick ?? tick)) / SIXTY_FPS_INTERVAL_MS;
        st.animation ||= { behavior, promise, ignoreEscapes };
        if (st.animation.behavior === behavior) st.lastTick = tick;
        if (isSelecting()) return next();
        if (waitElapsed > Date.now()) return next();

        if (scrollTop < Math.min(startTarget, st.calculatedTargetScrollTop)) {
          if (st.animation?.behavior === behavior) {
            if (behavior === "instant") {
              st.scrollTop = st.calculatedTargetScrollTop;
              return next();
            }
            st.velocity = (behavior.damping * st.velocity + behavior.stiffness * st.scrollDifference) / behavior.mass;
            st.accumulated += st.velocity * tickDelta;
            st.scrollTop += st.accumulated;
            if (st.scrollTop !== scrollTop) st.accumulated = 0;
          }
          return next();
        }

        if ((durationElapsed ?? 0) > Date.now()) {
          startTarget = st.calculatedTargetScrollTop;
          return next();
        }

        st.animation = undefined;
        // Still below the target: queue another scroll with the last requested animation.
        if (st.scrollTop < st.calculatedTargetScrollTop) {
          return scrollToBottom({
            animation: mergeAnimations(options(), options().resize),
            ignoreEscapes,
            duration: Math.max(0, (durationElapsed ?? 0) - Date.now()) || undefined,
          });
        }
        return st.isAtBottom;
      });
      return promise.then((atBottom) => {
        requestAnimationFrame(() => {
          if (!st.animation) {
            st.lastTick = undefined;
            st.velocity = 0;
          }
        });
        return atBottom;
      });
    };

    if (opts.wait !== true) st.animation = undefined;
    if (st.animation?.behavior === behavior) return st.animation.promise;
    return next();
  };

  const stopScroll = () => {
    setEscaped(true);
    setIsAtBottom(false);
  };

  const handleScroll = ({ target }: Event) => {
    if (target !== scrollEl) return;
    const { scrollTop, ignoreScrollToTop } = st;
    let lastScrollTop = st.lastScrollTop ?? scrollTop;
    st.lastScrollTop = scrollTop;
    st.ignoreScrollToTop = undefined;
    // When the user scrolls up while the animation plays the events may be merged: use the ignored one as the previous position.
    if (ignoreScrollToTop && ignoreScrollToTop > scrollTop) lastScrollTop = ignoreScrollToTop;
    isNearBottomState = st.isNearBottom;

    // Scroll events may come before a ResizeObserver event: a timeout lets resize events be ignored correctly.
    setTimeout(() => {
      if (st.resizeDifference || scrollTop === ignoreScrollToTop) return;
      if (isSelecting()) {
        setEscaped(true);
        setIsAtBottom(false);
        return;
      }
      const isScrollingDown = scrollTop > lastScrollTop;
      const isScrollingUp = scrollTop < lastScrollTop;
      if (st.animation?.ignoreEscapes) {
        st.scrollTop = lastScrollTop;
        return;
      }
      if (isScrollingUp) {
        setEscaped(true);
        setIsAtBottom(false);
      }
      if (isScrollingDown) setEscaped(false);
      if (!st.escapedFromLock && st.isNearBottom) setIsAtBottom(true);
    }, 1);
  };

  const handleWheel = ({ target, deltaY }: WheelEvent) => {
    let element = target as HTMLElement;
    while (!["scroll", "auto"].includes(getComputedStyle(element).overflow)) {
      if (!element.parentElement) return;
      element = element.parentElement;
    }
    // The browser may cancel wheel scrolling when the animation updates meanwhile: always escape on wheel up.
    if (element === scrollEl && deltaY < 0 && scrollEl.scrollHeight > scrollEl.clientHeight && !st.animation?.ignoreEscapes) {
      setEscaped(true);
      setIsAtBottom(false);
    }
  };

  /** Attachment for the scrolling element. Also lets an `overflow: visible` element scroll (as the React component does). */
  const scrollRef = (el: HTMLElement) => {
    scrollEl = el;
    if (getComputedStyle(el).overflow === "visible") el.style.overflow = "auto";
    el.addEventListener("scroll", handleScroll, { passive: true });
    el.addEventListener("wheel", handleWheel, { passive: true });
    return () => {
      el.removeEventListener("scroll", handleScroll);
      el.removeEventListener("wheel", handleWheel);
      if (scrollEl === el) scrollEl = null;
    };
  };

  /** Attachment for the content element whose height changes. */
  const contentRef = (content: HTMLElement) => {
    contentEl = content;
    let previousHeight: number | undefined;
    const ro = new ResizeObserver(([entry]) => {
      const { height } = entry.contentRect;
      const difference = height - (previousHeight ?? height);
      st.resizeDifference = difference;
      // The browser can overscroll past the target: adjust.
      if (st.scrollTop > st.targetScrollTop) st.scrollTop = st.targetScrollTop;
      isNearBottomState = st.isNearBottom;

      if (difference >= 0) {
        // Positive resize while at the bottom: follow it.
        const animation = mergeAnimations(options(), previousHeight ? options().resize : options().initial);
        scrollToBottom({
          animation,
          wait: true,
          preserveScrollPosition: true,
          duration: animation === "instant" ? undefined : RETAIN_ANIMATION_DURATION_MS,
        });
      } else if (st.isNearBottom) {
        // Negative resize that leaves us near the bottom: un-escape the lock.
        setEscaped(false);
        setIsAtBottom(true);
      }
      previousHeight = height;
      // Reset the resize difference after the scroll event (rAF) and the other timeout (1 ms).
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (st.resizeDifference === difference) st.resizeDifference = 0;
        }, 1);
      });
    });
    st.resizeObserver = ro;
    ro.observe(content);
    return () => {
      ro.disconnect();
      if (st.resizeObserver === ro) st.resizeObserver = undefined;
      if (contentEl === content) contentEl = null;
    };
  };

  return {
    scrollRef,
    contentRef,
    scrollToBottom,
    stopScroll,
    /** True at the bottom or within 70 px of it (same as the React hook). */
    get isAtBottom() {
      return isAtBottomState || isNearBottomState;
    },
    get isNearBottom() {
      return isNearBottomState;
    },
    get escapedFromLock() {
      return escapedFromLock;
    },
    state: st,
  };
}

export type StickToBottom = ReturnType<typeof createStickToBottom>;
