// Transcript states: chat shapes, markdown, fences, thinking, compaction, footers, error/retry, images, raw part, paged history.
import type { Part } from "@claude-ui/protocol";
import { QUICK_COMPACT_MARKER } from "@claude-ui/protocol";
import { subscribeReply } from "../../harness/scene.ts";
import { assistantText, userText } from "../common.ts";
import { chat, ID, MIN, NOW, settle, type State, sceneOf } from "./types.ts";

const usage = { inputTokens: 1200, outputTokens: 640, cacheReadTokens: 8000, cacheCreationTokens: 300 };
const turn = (id: string): Part => ({ type: "turn_result", id, durationMs: 42_000, costUsd: 0.0731, usage, isError: false });

/** Wait for lazy renderers (shiki, katex, mermaid) to finish. */
export const renderSettled = async (page: import("@playwright/test").Page) => {
  await page.waitForFunction(() => !document.querySelector('[data-testid="mermaid-placeholder"]'), undefined, { timeout: 30_000 }).catch(() => {});
  await settle(page, 1200);
};

/** Scroll the transcript (the scrollable ancestor of the first reply) to its top. */
const scrollTranscriptTop = async (page: import("@playwright/test").Page) => {
  await page.getByTestId("assistant-text").first().evaluate((el) => { for (let n: Element | null = el; n instanceof HTMLElement; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== "visible") n.scrollTop = 0; });
  await settle(page, 500);
};

const SHORT: Part[] = [
  userText("u1", "Add coupon codes to the checkout. A code takes a percentage off the cart total."),
  assistantText("a1", "I added `applyCoupon` in `src/checkout/coupons.ts`. It takes a percentage off the total and rejects an expired code.\n\nThe checkout form shows the new total."),
  turn("r1"),
];

const KITCHEN = [
  "# Heading one",
  "## Heading two",
  "### Heading three",
  "",
  "Plain paragraph with **bold**, *italic*, ~~strike~~, `inline code` and a [link](https://example.com/docs).",
  "",
  "- first item",
  "- second item",
  "  - nested item",
  "1. ordered one",
  "2. ordered two",
  "",
  "- [x] done task",
  "- [ ] open task",
  "",
  "> A block quote with `code`.",
  "",
  "| Code | Percent | Expires |",
  "| --- | ---: | :---: |",
  "| SPRING10 | 10 | 2026-04-01 |",
  "| VIP25 | 25 | never |",
  "",
  "```ts",
  "export function applyCoupon(total: number, coupon?: Coupon) {",
  "  if (!coupon) return total;",
  "  return Math.round(total * (1 - coupon.percent / 100));",
  "}",
  "```",
  "",
  "Inline math $E = mc^2$ and a block:",
  "",
  "$$",
  "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}",
  "$$",
  "",
  "```mermaid",
  "graph LR",
  "  Cart --> Coupon --> Total",
  "```",
  "",
  "日本語のテキストと中文文本，한국어 텍스트。",
  "",
  "<details open>",
  "<summary>Open section</summary>",
  "",
  "Visible body of the open section.",
  "",
  "</details>",
  "",
  "<details>",
  "<summary>Closed section</summary>",
  "",
  "Hidden body.",
  "",
  "</details>",
].join("\n");

const VIS = '<svg viewBox="0 0 240 120" width="100%"><rect x="20" y="70" width="40" height="40" fill="var(--primary)"/><rect x="90" y="40" width="40" height="70" fill="var(--chart-2)"/><rect x="160" y="10" width="40" height="100" fill="var(--chart-3)"/></svg>';

const older = { before: "p-older", pos: 1 };
const pagedSubscribe = () => {
  const s = chat(SHORT).sessions[0]!;
  const r = subscribeReply(s);
  return { ...r, snapshot: { ...r.snapshot!, page: { ...r.snapshot!.page, older } } };
};

export const states: Record<string, State> = {
  "session-transcript-short": { scene: chat(SHORT) },
  "session-transcript-streaming": {
    scene: chat([userText("u1", "Show me the coupon helper."), { type: "assistant_text", id: "a1", text: "Here is the helper:\n\n```ts\nexport function applyCoupon(total: number, coupon?: Coupon) {\n  if (!coupon) return total;\n  return Math.round(total * (1 - coupon.per", streaming: true }], { state: "running" }),
  },
  "session-transcript-markdown": { scene: chat([userText("u1", "Show every Markdown feature."), assistantText("a1", KITCHEN), turn("r1")]), steps: renderSettled },
  "session-transcript-markdown-top": { scene: chat([userText("u1", "Show every Markdown feature."), assistantText("a1", KITCHEN), turn("r1")]), steps: async (p) => { await renderSettled(p); await scrollTranscriptTop(p); } },
  "session-transcript-visualize": { scene: chat([userText("u1", "Chart the sales."), assistantText("a1", `Here is the chart:\n\n\`\`\`visualize\n${VIS}\n\`\`\`\n\nDone.`)]), steps: async (p) => { await p.locator('[data-testid="visualize-frame"]').first().waitFor(); await p.frameLocator('[data-testid="visualize-frame"] iframe').first().locator("svg").first().waitFor({ timeout: 10_000 }).catch(() => {}); await settle(p, 1000); } },
  "session-transcript-shell-fence": { scene: chat([userText("u1", "How do I run the tests?"), assistantText("a1", "Run the suite:\n\n```bash\nnpm test -- --run src/checkout\n```\n\nThen the linter:\n\n```sh\nnpm run lint\n```")]), steps: renderSettled },
  // Reasoning text is never rendered (OpenCode default, GH-133): while a turn runs the "Thinking" row shows, a finished reasoning part shows nothing.
  "session-transcript-thinking-open": { scene: chat([userText("u1", "Plan the coupon work."), { type: "thinking", id: "th1", text: "The cart total lives in cart.ts.", streaming: true }], { state: "running" }), steps: async (p) => { await p.getByTestId("thinking").first().waitFor(); await settle(p); } },
  "session-transcript-thinking-closed": { scene: chat([userText("u1", "Plan the coupon work."), { type: "thinking", id: "th1", text: "The cart total lives in cart.ts.\nA coupon needs a percent and an expiry.", streaming: false }, assistantText("a1", "I will add the helper first, then the form.")]) },
  "session-transcript-compaction": { scene: chat([userText("u1", "Add coupons."), assistantText("a1", "Done."), { type: "compaction", id: "c1", trigger: "auto", summary: "The user asked for coupon codes. `applyCoupon` was added to `coupons.ts`." }, userText("u2", "Now add tests."), assistantText("a2", "Added two tests.")]) },
  "session-transcript-turn-footer": { scene: chat([userText("u1", "Fix the badge."), assistantText("a1", "Fixed: the count reads the stored cart."), turn("r1")]) },
  "session-transcript-error": { scene: chat([userText("u1", "Fix the badge."), { type: "notice", id: "n1", level: "warning", text: "Request failed: the model is overloaded. Try again in a moment." }, { type: "turn_result", id: "r1", durationMs: 3000, usage, isError: true }], { state: "error" }) },
  "session-transcript-retry": {
    scene: chat([userText("u1", "Fix the badge."), { type: "model_retry", id: "model_retry", retry: { attempt: 2, message: "Provider is overloaded", next: NOW + 20_000 } }], { state: "running" }),
  },
  "session-transcript-quick-compact": {
    scene: chat([userText("u1", `${QUICK_COMPACT_MARKER} source=${"c3a5e7f9-4b26-4d8a-8f1c-5a2b7d9e4f04"}\nDigest of the earlier session: coupons were added, the payment SDK was upgraded.`), assistantText("a1", "I have the digest. What next?")]),
    steps: async (p) => { await p.getByTestId("quick-compact-toggle").click(); await settle(p); },
  },
  "session-transcript-history-loading": {
    scene: chat(SHORT, { replies: { "session.subscribe": pagedSubscribe, "session.page": () => new Promise(() => {}) } }),
    steps: async (p) => { await p.getByTestId("session-area").locator("[data-session-id]").first().evaluate((el) => { const s = el.querySelector<HTMLElement>("[data-testid=timeline], [class*=overflow-y]") ?? el; s.scrollTop = 0; }); await settle(p, 800); },
  },
  "session-transcript-images": {
    scene: chat([{ type: "user_text", id: "u1", text: "Which one is the logo?", images: ["data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#4f46e5"/><circle cx="80" cy="50" r="30" fill="#fbbf24"/></svg>')] }, assistantText("a1", "The round yellow mark on blue is the logo.")]),
    steps: async (p) => { await settle(p, 800); },
  },
  "session-transcript-raw": { scene: chat([userText("u1", "Anything odd?"), { type: "raw", id: "raw1", message: { type: "system", subtype: "unknown_event", detail: { code: 7, note: "unrecognised message" } } }, assistantText("a1", "One unrecognised message above.")]) },
};
void ID; void MIN;

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
