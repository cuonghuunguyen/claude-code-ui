// @module-tag user-visible
// Ported from packages/web/src/run-card.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// TODO(codemod): React API `ReactNode` from "react" has no Svelte equivalent here; rewrite the code that uses it.
import { act, createRoot, h, htmlSnippet } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RunCard from "./run-card.svelte";
// TODO(codemod): type RunCardProps of ./run-card.tsx not found on the Svelte side
type RunCardProps = any;

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(null)));

// The expand state outlives a remount (useExpanded), so each test gets its own id.
let n = 0;
beforeEach(() => n++);
const props = (over: Partial<RunCardProps> = {}): RunCardProps => ({
  id: `run-${n}`,
  label: "Inline task",
  summary: "Find the callers of foo",
  status: "done",
  model: "haiku",
  usage: { input: 1200, output: 300, cacheRead: 500, cacheWrite: 0 },
  turns: { used: 3, max: 10 },
  filesChanged: [],
  stepCount: 2,
  steps: htmlSnippet("<div data-testid=\"step\">a step</div>") /* TODO(codemod): JSX <div> */,
  ...over,
});
const render = (p: RunCardProps, wrap?: (n: ReactNode) => ReactNode) => act(async () => root.render(wrap ? wrap(h(RunCard, { ...p })) : h(RunCard, { ...p })));
const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (node: Element | null) => act(async () => (node as HTMLElement).click());
const header = () => el.querySelector<HTMLElement>('[data-testid="run-card"] button')!;

it("awaiting a permission holds the card and its steps open", async () => {
  await render(props({ status: "running", awaiting: true }));
  expect(q("step")).not.toBeNull();
});

