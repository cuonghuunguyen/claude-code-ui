// @module-tag user-visible
// Ported from packages/web/src/app-terminal-lazy-main-cancel.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-397: a terminal tab whose code-split panel is not loaded yet (own module graph). Copy of the GH-374 harness.
// GH-374: the terminal panel is code split (React.lazy). Its first mount in a page load suspends and commits after the render that
// caused it. This file is its own module graph, so the panel here is not loaded yet when the test moves a pane.
import { TERM, el, start, term } from "./app-terminal-lazy-harness.svelte.ts";
import { settle } from "@/lib/test-root.svelte.ts";
import { expect, it, vi } from "vitest";
import { press } from "./app-test-utils.svelte.ts";

// The chunk is gated: the press must land before it mounts, whatever the load of the machine.
const gate = vi.hoisted(() => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; });
vi.mock("@/files/terminal-panel.svelte", async (orig) => (await gate.p, orig()));

it("a pointer press after Ctrl+` and before the chunk mounts cancels the pending focus (phone switcher tap, home main)", async () => {
  await start({ side: "right", areas: { side: ["changes", "files", "graph", "plan"], bottom: [], main: ["terminal"] } });
  document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "`", code: "Backquote", ctrlKey: true })); await settle();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); await settle();
  gate.open(); await settle();
  await vi.waitFor(() => expect(el.querySelector(`[data-pane-tab-body="${TERM}"] [data-testid="terminal-view"]`)).not.toBeNull());
  await (new Promise((r) => setTimeout(r, 300))); await settle();
  expect(term.focused).toBe(0);
});
