// @module-tag user-visible
// @vitest-environment jsdom
// The component kit of visualize fences (GH-1146) run in jsdom: no layout there, so the width is stubbed to a 360px phone frame.
import { beforeAll, beforeEach, expect, it } from "vitest";
import { VISUALIZE_KIT_JS } from "./visualize-kit.ts";

beforeAll(() => {
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 360 });
  globalThis.ResizeObserver = class {
    constructor(private cb: () => void) {}
    observe() {
      this.cb();
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  new Function(VISUALIZE_KIT_JS)(); // the shell runs it as a script of the frame
});
beforeEach(() => {
  document.body.innerHTML = "";
});

const mount = (html: string): HTMLElement => {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
};
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

it("v-bars draws one focusable bar per value with a name: value label, colours from host tokens only, and redraws on themechange", () => {
  const host = mount('<v-bars unit="ms">{"api":120,"db":340}</v-bars>');
  const bars = [...host.querySelectorAll(".v-bar")];
  expect(bars.map((b) => b.getAttribute("aria-label"))).toEqual(["api: 120ms", "db: 340ms"]);
  for (const b of bars) {
    expect(b.getAttribute("tabindex")).toBe("0");
    expect(b.getAttribute("role")).toBe("img");
  }
  const svg = host.querySelector("svg")!;
  expect(host.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
  expect([...host.querySelectorAll<SVGElement>(".v-bar")].every((b) => /var\(--chart-\d\)/.test(b.getAttribute("style")!))).toBe(true);
  window.dispatchEvent(new Event("themechange"));
  expect(host.querySelector("svg")).not.toBe(svg);
  expect(host.querySelectorAll(".v-bar")).toHaveLength(2);
});

it("bad component data shows the error box with the message and the raw text", () => {
  const host = mount('<v-donut>{oops</v-donut><v-line>{"x":[1],"a":[1,2]}</v-line>');
  const boxes = [...host.querySelectorAll(".v-error")];
  expect(boxes).toHaveLength(2);
  expect(boxes[0]!.textContent).toContain("<v-donut>");
  expect(boxes[0]!.textContent).toContain("{oops");
  expect(boxes[1]!.textContent).toContain('"a" must be 1 numbers');
  expect(boxes[1]!.textContent).toContain('"a":[1,2]');
});

it("v-diff reads a child script text/plain so code with < survives", () => {
  const host = mount('<v-diff file="a.ts"><script type="text/plain">@@ -1,2 +1,2 @@\n-const a: Array<T> = [];\n+const a: Set<T> = new Set();\n keep</script></v-diff>');
  expect(host.querySelectorAll(".r.add")).toHaveLength(1);
  expect(host.querySelectorAll(".r.del")).toHaveLength(1);
  expect(host.querySelector(".r.add .c")!.textContent).toBe("const a: Set<T> = new Set();");
  expect(host.querySelector(".f")!.textContent).toContain("a.ts");
});

it("matrix cells added after load get icons", async () => {
  const host = mount('<table class="v-matrix"><tr><th>x</th><th>A</th></tr></table>');
  const row = document.createElement("tr");
  row.innerHTML = "<td>opt</td><td>yes</td>";
  host.querySelector("table")!.append(row);
  await new Promise((r) => setTimeout(r));
  const icon = host.querySelector(".v-m.yes");
  expect(icon?.getAttribute("aria-label")).toBe("yes");
});

it("line chart: arrow keys step the tooltip; legend button hides a series, the last one stays", () => {
  const host = mount('<v-line unit="ms">{"x":["Mon","Tue","Wed"],"p50":[10,12,9],"p95":[30,28,41]}</v-line>');
  const tip = () => host.querySelector<HTMLElement>(".v-tip")!;
  const svg = () => host.querySelector("svg")!;
  svg().dispatchEvent(new FocusEvent("focus"));
  expect(tip().hidden).toBe(false);
  expect(tip().textContent).toContain("Wed"); // starts at the last point
  key(svg(), "ArrowLeft");
  expect(tip().textContent).toContain("Tue");
  key(svg(), "Home");
  expect(tip().textContent).toContain("Mon");
  key(svg(), "End");
  expect(tip().textContent).toContain("Wed");
  const legend = () => [...host.querySelectorAll<HTMLButtonElement>(".v-lg")];
  legend()[0]!.click();
  expect(legend().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  legend()[1]!.click(); // the last visible series cannot be hidden
  expect(legend().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  expect(host.querySelector("table.v-sr")).not.toBeNull();
});
