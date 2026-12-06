// @module-tag user-visible
// Ported from packages/web/src/components/ai-elements/conversation.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { expect, it, vi } from "vitest";
import ConversationScrollButton from "./conversation-scroll-button.svelte";

vi.mock("use-stick-to-bottom", () => ({ StickToBottom: () => null, useStickToBottomContext: () => ({ isAtBottom: false, scrollToBottom: () => {} }) }));

it("the scroll-to-bottom button has an accessible name and is a 44px target on a coarse pointer", async () => {
  const el = document.createElement("div");
  createRoot(el).render(ConversationScrollButton, {}); await settle();
  const btn = el.querySelector("button")!;
  expect(btn.getAttribute("aria-label")).toBe("Scroll to bottom");
  expect(btn.className).toContain("pointer-coarse:size-11");
});
