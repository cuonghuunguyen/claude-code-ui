// @module-tag regression
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { stickToEnd } from "./stick-to-end.ts";

const callbacks: Array<() => void> = [];
const offs: Array<() => void> = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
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
  offs.push(off);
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
  b.root.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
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

it("the Home key keeps the view at the start while rows measured above move it", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.scrollTo(300000);
  b.root.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  b.scrollTo(150000); // smooth scroll up passes the middle
  b.root.scrollTop = 14000; // a height correction above the view moved it off the start
  b.grow(408000);
  expect(b.root.scrollTop).toBe(0);
});

function press(root: HTMLElement, y: number) {
  const down = new MouseEvent("pointerdown", { bubbles: true, clientY: y }) as PointerEvent;
  Object.defineProperty(down, "target", { value: root });
  document.dispatchEvent(down);
}

it("a drag of the scrollbar thumb to the bottom edge asks for the end, and the end follows the growing range", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.getBoundingClientRect = () => ({ bottom: 900 }) as DOMRect;
  press(b.root, 100);
  b.scrollTo(200000);
  document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientY: 899 }));
  b.grow(450000); // the range grew under the thumb after the last mouse event
  expect(b.root.scrollTop).toBe(450000 - 800);
});

it("a short drag upward at the end, or a drag that does not reach the bottom edge, does not latch", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.getBoundingClientRect = () => ({ bottom: 900 }) as DOMRect;
  b.scrollTo(399200);
  press(b.root, 500);
  b.scrollTo(399000);
  document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientY: 450 }));
  b.grow(450000);
  expect(b.root.scrollTop).toBe(399000);
  press(b.root, 100);
  b.scrollTo(200000);
  document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientY: 500 }));
  b.grow(460000);
  expect(b.root.scrollTop).toBe(200000);
});

it("Cmd+Down is the End key and Cmd+Up the Home key on macOS", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", metaKey: true, bubbles: true }));
  b.scrollTo(100000);
  b.grow(408000);
  expect(b.root.scrollTop).toBe(408000 - 800);
});

it("a text selection dragged down past the bottom edge (pointer moves while pressed) does not latch the end", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.getBoundingClientRect = () => ({ bottom: 900 }) as DOMRect;
  press(b.root, 100);
  document.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY: 500 }));
  b.scrollTo(200000); // autoscroll
  document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientY: 899 }));
  b.grow(450000);
  expect(b.root.scrollTop).toBe(200000);
});

it("a click on the scrollbar arrow at the bottom is not a drag to the end", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  document.body.append(b.root);
  b.root.getBoundingClientRect = () => ({ bottom: 900 }) as DOMRect;
  press(b.root, 890);
  b.scrollTo(40);
  document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientY: 890 }));
  b.grow(450000);
  expect(b.root.scrollTop).toBe(40);
});

it("End and Home work when the focus is on the element around the box (a click in the diff focuses its wrapper, which has nothing to scroll)", { tags: ["regression"] }, () => {
  const b = box(400000, 800);
  const wrapper = document.createElement("div");
  wrapper.tabIndex = -1;
  wrapper.append(b.root);
  document.body.append(wrapper);
  press(b.root, 100); // a click in the box
  const end = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
  wrapper.dispatchEvent(end);
  expect(end.defaultPrevented).toBe(true);
  expect(b.root.scrollTop).toBe(400000 - 800);
  b.grow(408000);
  expect(b.root.scrollTop).toBe(408000 - 800);
  wrapper.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
  expect(b.root.scrollTop).toBe(0);
});
