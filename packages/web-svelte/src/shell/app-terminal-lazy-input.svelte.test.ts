// @module-tag user-visible
// Ported from packages/web/src/app-terminal-lazy-input.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-382: the terminal panel is code split (React.lazy) and its chunk is gated here, so it mounts only after the user pressed a key
// following a move. This file is its own module graph, so the panel is not loaded when the test moves a pane.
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

it("a key pressed after a move, before the terminal's code-split panel has loaded, leaves the focus where the user put it (GH-382)", async () => {
  await start({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: ["terminal"] } });
  await moveByContextMenu(tab("side-panel", "files"));
  await (new Promise((r) => setTimeout(r, 100))); await settle();
  await moveByContextMenu(tab("bottom-panel", "files"));
  await (new Promise((r) => setTimeout(r, 100))); await settle();
  expect(el.querySelector('[data-testid="terminal-view"]')).toBeNull();
  expect(document.activeElement).toBe(tab("side-panel", "files"));
  const next = el.querySelector<HTMLElement>('[data-testid="dock-maximize"]')!;
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); await settle();
  next.focus();
  await gate.open(); await settle();
  await vi.waitFor(() => expect(el.querySelector('[data-testid="terminal-view"]')).not.toBeNull());
  await (new Promise((r) => setTimeout(r, 300))); await settle();
  expect(term.focused).toBe(0);
  expect(document.activeElement).toBe(next);
  const t = tab("bottom-panel", "terminal");
  await (t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })), t.click()); await settle();
  await vi.waitFor(() => expect(term.focused).toBe(1));
});
