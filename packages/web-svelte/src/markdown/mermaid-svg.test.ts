// @module-tag regression
import { describe, expect, it } from "vitest";
import { cleanSvg } from "./mermaid-svg";

describe("cleanSvg", () => {
  it("turns a mermaid label with <br/> into well-formed XML so the SVG file and the PNG decode", () => {
    const svg = '<svg viewBox="0 0 10 10"><foreignObject><div>one<br>two</div></foreignObject></svg>';
    const xml = cleanSvg(svg);
    expect(xml).not.toMatch(/<br>/);
    expect(new DOMParser().parseFromString(xml, "image/svg+xml").querySelector("parsererror")).toBeNull();
    expect(xml).toContain("one");
    expect(xml).toContain("two");
  });
});
