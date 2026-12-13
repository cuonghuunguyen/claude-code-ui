// Same jsdom stand-ins as packages/web/src/vitest.setup.ts, minus React's act flag.
// jsdom's getComputedStyle matches every UA rule per element; floating-ui (bits-ui popups) calls it for each ancestor on every open. No test asserts layout.
if (typeof window !== "undefined") {
  window.getComputedStyle = (el: Element) => (el as HTMLElement).style ?? new CSSStyleDeclaration();
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as never;
}
