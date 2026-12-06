// @module-tag user-visible
// Ported from packages/web/src/app-terminal-lazy-request.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-382: the terminal panel is code split (React.lazy) and its chunk is gated here, so it mounts only after the user asked for it
// (a pane tab click) while it was still loading after a move. Own file: the gate opens once per module graph. This file is its own module graph, so the panel is not loaded when the test moves a pane.
import { act, settle } from "@/lib/test-root.svelte.ts";
import { expect, it, vi } from "vitest";
// TODO(codemod): el of ./app-terminal-lazy-harness.tsx not found on the Svelte side
const el: any = undefined;
// TODO(codemod): start of ./app-terminal-lazy-harness.tsx not found on the Svelte side
const start: any = undefined;
// TODO(codemod): tab of ./app-terminal-lazy-harness.tsx not found on the Svelte side
const tab: any = undefined;
// TODO(codemod): moveByContextMenu of ./app-terminal-lazy-harness.tsx not found on the Svelte side
const moveByContextMenu: any = undefined;
// TODO(codemod): term of ./app-terminal-lazy-harness.tsx not found on the Svelte side
const term: any = undefined;

const gate = vi.hoisted(() => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; });
vi.mock("@/files/terminal-panel.svelte", async (orig) => (await gate.p, orig()));

it("a click on the Terminal pane tab while its code-split panel still loads after a move focuses the shell once it mounts (GH-382)", async () => {
  await start({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: ["terminal"] } });
  await moveByContextMenu(tab("side-panel", "files"));
  await (new Promise((r) => setTimeout(r, 100))); await settle();
  await moveByContextMenu(tab("bottom-panel", "files"));
  await (new Promise((r) => setTimeout(r, 100))); await settle();
  expect(el.querySelector('[data-testid="terminal-view"]')).toBeNull();
  const t = tab("bottom-panel", "terminal");
  await (t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })), t.click()); await settle();
  await gate.open(); await settle();
  await vi.waitFor(() => expect(el.querySelector('[data-testid="terminal-view"]')).not.toBeNull());
  await (new Promise((r) => setTimeout(r, 300))); await settle();
  expect(term.focused).toBe(1);
});
