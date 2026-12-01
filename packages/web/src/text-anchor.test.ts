// @module-tag contract
// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { anchorOf, resolve } from "./text-anchor.ts";

let el: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="r"><p>Use <strong>option A</strong> for the cache.</p><p>Then use option A again, and finish.</p></div>';
  el = document.getElementById("r")!;
});
const rangeOf = (node: Node, a: number, b: number) => {
  const r = document.createRange();
  r.setStart(node, a);
  r.setEnd(node, b);
  return r;
};

it("anchors a selection with its context and finds it again in the same text", () => {
  const strong = el.querySelector("strong")!.firstChild!;
  const anchor = anchorOf(rangeOf(strong, 0, 8), el)!;
  expect(anchor).toEqual({ quote: "option A", prefix: "Use ", suffix: " for the cache.Then use option A" });
  expect(resolve(anchor, el)!.toString()).toBe("option A");
});

it("two occurrences: the context picks the one that was selected", () => {
  const second = el.querySelectorAll("p")[1]!.firstChild as Text;
  const at = second.data.indexOf("option A");
  const anchor = anchorOf(rangeOf(second, at, at + 8), el)!;
  const found = resolve(anchor, el)!;
  expect(found.startContainer).toBe(second);
  expect(found.startOffset).toBe(at);
});

it("survives a re-render that replaces every DOM node (markdown), and a missing quote resolves to nothing", () => {
  const strong = el.querySelector("strong")!.firstChild!;
  const anchor = anchorOf(rangeOf(strong, 0, 8), el)!;
  el.innerHTML = '<p>Use <em>option</em><em> A</em> for the cache.</p><p>Then use option A again, and finish.</p>';
  const found = resolve(anchor, el)!;
  expect(found.toString()).toBe("option A");
  expect(found.startContainer.parentElement!.tagName).toBe("EM");
  el.innerHTML = "<p>Something else entirely.</p>";
  expect(resolve(anchor, el)).toBeUndefined();
});

it("a range outside the element, a blank range and a long quote", () => {
  const out = document.createElement("p");
  out.textContent = "outside";
  document.body.append(out);
  expect(anchorOf(rangeOf(out.firstChild!, 0, 3), el)).toBeUndefined();
  const t = el.querySelector("p")!.firstChild!;
  expect(anchorOf(rangeOf(t, 3, 4), el)).toBeUndefined();
  el.innerHTML = `<p>${"word ".repeat(100)}</p>`;
  const long = anchorOf(rangeOf(el.firstChild!.firstChild!, 0, 500), el)!;
  expect(long.quote.length).toBe(300);
});
