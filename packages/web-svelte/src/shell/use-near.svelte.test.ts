// @module-tag user-visible
// Ported from packages/web/src/lib/use-near.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle, useRef } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
// TODO(codemod): ./use-near.ts is gone from packages/web/src; import its names from the Svelte side.
// import { useNear } from "./use-near.ts";

const created: { cb: (e: { target: Element; isIntersecting: boolean }[]) => void; opts: IntersectionObserverInit; observed: Set<Element>; disconnected: boolean }[] = [];
class FakeObserver {
  rec: (typeof created)[number];
  constructor(cb: never, opts: IntersectionObserverInit) {
    this.rec = { cb, opts, observed: new Set(), disconnected: false };
    created.push(this.rec);
  }
  observe(el: Element) { this.rec.observed.add(el); }
  unobserve(el: Element) { this.rec.observed.delete(el); }
  disconnect() { this.rec.disconnected = true; }
}
afterEach(() => (created.length = 0, vi.unstubAllGlobals(), (document.body.innerHTML = "")));

function Probe({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNear(ref);
  return undefined /* TODO(codemod): JSX <div> with dynamic content */;
}

it("near flips true when the observer reports intersection and false after; one observer serves two elements", async () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(undefined /* TODO(codemod): JSX fragment <><Probe id="a" /><Probe id="b" /></> */); await settle();
  expect(created).toHaveLength(1);
  expect(created[0]!.opts.rootMargin).toBe("800px");
  const [a, b] = [el.querySelector("#a")!, el.querySelector("#b")!];
  expect(a.getAttribute("data-near")).toBe("false");
  await created[0]!.cb([{ target: a, isIntersecting: true }]); await settle();
  expect(a.getAttribute("data-near")).toBe("true");
  expect(b.getAttribute("data-near")).toBe("false");
  await created[0]!.cb([{ target: a, isIntersecting: false }]); await settle();
  expect(a.getAttribute("data-near")).toBe("false");
  root.unmount(); await settle();
  expect(created[0]!.disconnected).toBe(true);
});

it("is false where there is no IntersectionObserver", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(Probe /* TODO(codemod): React component */, { id: "a" }); await settle();
  expect(el.querySelector("#a")!.getAttribute("data-near")).toBe("false");
  root.unmount(); await settle();
});
