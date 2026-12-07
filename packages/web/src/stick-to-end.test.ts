// @module-tag regression
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { stickToEnd } from "./stick-to-end.ts";

const callbacks: Array<() => void> = [];
afterEach(() => {
  callbacks.length = 0;
  vi.unstubAllGlobals();
});

// jsdom has no layout: the box's heights are plain numbers the test changes, the resize callback is fired by hand.
function box(scrollHeight: number, clientHeight: number) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
        callbacks.push(cb);
      }
      observe() {}
      disconnect() {
        callbacks.splice(callbacks.indexOf(this.cb), 1);
      }
    },
  );
  const root = document.createElement("div");
  const size = { scrollHeight, clientHeight };
  // Like a browser: the position is at most the scroll height less the box.
  root.scrollTo = ((o: ScrollToOptions) => {
    root.scrollTop = Math.min(o.top!, size.scrollHeight - size.clientHeight);
  }) as never;
  Object.defineProperty(root, "scrollHeight", { get: () => size.scrollHeight });
  Object.defineProperty(root, "clientHeight", { get: () => size.clientHeight });
  const off = stickToEnd(root, document.createElement("div"));
  const scrollTo = (top: number) => {
    root.scrollTop = top;
    root.dispatchEvent(new Event("scroll"));
  };
  return {
    root,
    size,
    off,
    scrollTo,
    // The browser sends the scroll event of a scroll the script made.
    grow: (h: number) => {
      const before = root.scrollTop;
      size.scrollHeight = h;
      callbacks.forEach((c) => c());
      if (root.scrollTop !== before) root.dispatchEvent(new Event("scroll"));
    },
  };
}

it("a view at the end stays at the end while the estimated scroll height grows (End on a wrapped 20000-line diff reaches the last line)", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  b.scrollTo(400000 - 800); // End: the browser scrolls to the estimated end
  b.grow(400400); // the rows drawn there were measured taller
  expect(b.root.scrollTop).toBe(400400 - 800);
  b.grow(401000);
  expect(b.root.scrollTop).toBe(401000 - 800);
});

it("keeps following when the height grows again before the scroll event of its own scroll arrives", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  b.scrollTo(400000 - 800);
  b.grow(400400); // the view moves to the new end
  b.size.scrollHeight = 400900; // grown again before the scroll event of that move
  b.root.dispatchEvent(new Event("scroll"));
  b.grow(401500);
  expect(b.root.scrollTop).toBe(401500 - 800);
});

it("the End key keeps the view following while the smooth scroll to the end is still on its way", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  b.scrollTo(100000); // smooth scroll passes through the middle
  b.grow(408000);
  expect(b.root.scrollTop).toBe(408000 - 800);
  b.root.dispatchEvent(new WheelEvent("wheel"));
  b.scrollTo(300000);
  b.grow(416000);
  expect(b.root.scrollTop).toBe(300000);
});

it("a view that is not at the end is not moved when the scroll height grows", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  b.scrollTo(1000);
  b.grow(400400);
  expect(b.root.scrollTop).toBe(1000);
  b.scrollTo(400400 - 800);
  b.scrollTo(300000); // the user scrolled away from the end
  b.grow(401000);
  expect(b.root.scrollTop).toBe(300000);
});

it("cleanup stops following and removes its listeners", { tags: ["regression"] }, () => {
  const add = vi.spyOn(document, "addEventListener");
  const remove = vi.spyOn(document, "removeEventListener");
  const b = box(1000, 100);
  b.scrollTo(900);
  b.off();
  b.root.scrollTop = 0;
  b.grow(2000);
  expect(b.root.scrollTop).toBe(0);
  expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(add.mock.calls.map((c) => c[0]).sort());
  add.mockRestore();
  remove.mockRestore();
});

it("the End key in another pane does not latch this diff", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  const other = document.createElement("div");
  document.body.append(b.root, other);
  b.scrollTo(100000);
  other.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  b.grow(400400);
  expect(b.root.scrollTop).toBe(100000);
});

it("scrolling up from the end after the End key ends the following", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  b.scrollTo(100000);
  b.grow(400400);
  expect(b.root.scrollTop).toBe(400400 - 800);
  b.scrollTo(200000); // scrollbar arrow, programmatic: no wheel or pointer event
  b.grow(401000);
  expect(b.root.scrollTop).toBe(200000);
});
