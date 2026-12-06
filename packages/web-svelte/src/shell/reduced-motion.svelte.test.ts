// @module-tag user-visible
// Ported from packages/web/src/reduced-motion.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { createRoot, settle } from "@/lib/test-root.svelte.ts";
import { expect, it } from "vitest";
import Shimmer from "@/components/ai-elements/shimmer/shimmer.svelte";
import ToolStatusMark from "@/components/ai-elements/tool/tool-status-mark.svelte";

// prefers-reduced-motion: reduce, set before motion reads it.
window.matchMedia = ((query: string) => ({
  matches: query.includes("reduce"),
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const el = document.createElement("div");
document.body.append(el);

it("under prefers-reduced-motion the shimmer is plain text and the spinner does not spin", async () => {
  const marks = document.createElement("div");
  el.append(marks);
  const markRoot = createRoot(marks);
  const shimmerHost = document.createElement("div");
  el.prepend(shimmerHost);
  const shimmerRoot = createRoot(shimmerHost);
  shimmerRoot.render(Shimmer, { as: "span", text: "Thinking" });
  markRoot.render(ToolStatusMark, { state: "input-available" });
  await settle();
  const shimmer = el.querySelector("span")!;
  expect(shimmer.textContent).toBe("Thinking");
  expect(shimmer.className).not.toContain("text-transparent");
  expect(el.querySelector("svg.animate-spin")?.getAttribute("class")).toContain("motion-reduce:animate-none");
});
