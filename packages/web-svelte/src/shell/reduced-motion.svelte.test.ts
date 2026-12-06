// @module-tag user-visible
// Ported from packages/web/src/reduced-motion.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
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
const root = createRoot(el);

it("under prefers-reduced-motion the shimmer is plain text and the spinner does not spin", async () => {
  root.render(undefined /* TODO(codemod): JSX fragment <>
        <Shimmer as="span">Thinking</Shimmer>
        <ToolStatusMark state=" */); await settle();
  const shimmer = el.querySelector("span")!;
  expect(shimmer.textContent).toBe("Thinking");
  expect(shimmer.className).not.toContain("text-transparent");
  expect(el.querySelector("svg.animate-spin")?.getAttribute("class")).toContain("motion-reduce:animate-none");
});
