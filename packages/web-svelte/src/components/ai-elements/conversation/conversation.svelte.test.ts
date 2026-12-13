// @module-tag user-visible
// Ported from packages/web/src/components/ai-elements/conversation.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { expect, it } from "vitest";
import type { StickToBottom } from "@/lib/stick-to-bottom.svelte";
import ConversationScrollButton from "./conversation-scroll-button.svelte";
import { StickToBottomContext } from "./context";

it("the scroll-to-bottom button has an accessible name and is a 44px target on a coarse pointer", async () => {
  const el = document.createElement("div");
  // The stick-to-bottom state of a Conversation scrolled up (React: the mocked useStickToBottomContext).
  const scrolledUp = { isAtBottom: false, scrollToBottom: () => {} } as unknown as StickToBottom;
  createRoot(el).render(WithContext, { setup: () => StickToBottomContext.set(scrolledUp), child: h(ConversationScrollButton, {}) });
  await settle();
  const btn = el.querySelector("button")!;
  expect(btn.getAttribute("aria-label")).toBe("Scroll to bottom");
  expect(btn.className).toContain("pointer-coarse:size-11");
});
