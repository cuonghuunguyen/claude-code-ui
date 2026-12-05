// Side pane states: aside popup, discussion panel, artifacts pane + preview, back panel, selection menu + quote button.
import type { Discussion, Part } from "@claude-ui/protocol";
import { assistantText, DEMO, toolCall, userText } from "../common.ts";
import { SETTINGS } from "../../../../docs/site/shots/defaults.ts";
import { chat, ID, MIN, NOW, settle, type State, sceneOf } from "./types.ts";

const REPLY = [
  "I can add coupon codes in two steps.",
  "First, `applyCoupon` takes a percentage off the cart total and throws when the code has expired.",
  "Second, the checkout form shows the new total and the error message of an expired code.",
].join("\n\n");
const BASE: Part[] = [userText("u1", "Add coupon codes to the checkout. A code takes a percentage off the cart total."), assistantText("a1", REPLY)];

const discussion: Discussion = {
  id: "d1", partId: "a1", at: NOW - 3 * MIN, title: "I can add coupon codes in two steps.", state: "active",
  points: [
    { id: "p1", at: NOW - 3 * MIN, anchor: { quote: "throws when the code has expired", prefix: "off the cart total and ", suffix: "." }, sessionId: "aaaaaaaa-1111-4b7a-9a41-0c2b7e8f1a01", title: "Should it throw or return an error value?", status: "done", outcome: "Return a result object, do not throw.\nThe form reads its message.", outcomeAt: NOW - 2 * MIN },
    { id: "p2", at: NOW - 2 * MIN, anchor: { quote: "shows the new total", prefix: "Second, the checkout form ", suffix: " and the error" }, sessionId: "bbbbbbbb-2222-4b7a-9a41-0c2b7e8f1a02", title: "Where does the discount show?", status: "open" },
  ],
};
const settingsWith = (patch: Record<string, unknown>) => ({ "settings.get": { ...SETTINGS, settings: { ...SETTINGS.settings, ...patch } } });

const ART_HTML = `${DEMO}/.claude/reports/coupon-report.html`;
const ARTIFACTS: Part[] = [
  userText("u1", "Publish a report of the coupon rules."),
  { type: "tool_call", id: "ar1", toolUseId: "ar1", tool: "Artifact", input: { file_path: ART_HTML, title: "Coupon rules report" }, status: "done", endedAt: NOW - 5 * MIN },
  { type: "tool_result", id: "ar1:result", toolUseId: "ar1", output: "Published to the local page.", isError: false },
  assistantText("a1", "The report is published."),
];

const select = (text: string) => async (p: import("@playwright/test").Page) => {
  await p.evaluate((needle) => {
    const walker = document.createTreeWalker(document.querySelector('[data-testid="assistant-text"]')!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.textContent!.indexOf(needle);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length);
      const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
      const box = r.getBoundingClientRect();
      n.parentElement!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: box.right, clientY: box.bottom }));
      return;
    }
  }, text);
  await settle(p, 600);
};

export const states: Record<string, State> = {
  // The Aside ask box exists only while a permission or question waits: open it and type a question.
  "session-pane-aside-popup": {
    scene: chat([userText("u1", "Add coupon codes."), toolCall("t1", "Bash", { command: "npm ci", description: "Install" }, "pending"), { type: "permission_request", id: "perm1", requestId: "perm1", toolUseId: "t1", tool: "Bash", input: { command: "npm ci", description: "Install" }, suggestions: [], settled: false, at: NOW - MIN }], { state: "needs_input" }),
    steps: async (p) => { await p.getByTestId("aside-ask-open").first().click(); await p.getByRole("textbox").last().fill("What does applyCoupon return?"); await settle(p, 600); },
  },
  "session-pane-discussion": { scene: chat(BASE, { replies: settingsWith({ discussion: { byOwner: { [ID]: [discussion] } } }) }), steps: async (p) => { await settle(p, 800); } },
  "session-pane-artifacts": {
    scene: chat(ARTIFACTS, { storage: { "claude-ui.paneTabs": JSON.stringify({ side: "artifacts" }) } }),
    steps: async (p) => { await p.getByTestId("artifact-row").first().click({ timeout: 3000 }).catch(() => {}); await settle(p, 800); },
    desktopOnly: true,
  },
  "session-pane-artifact-preview": {
    scene: chat(ARTIFACTS, { replies: { "session.artifactPreview": { url: "about:blank", size: 1200, mtime: NOW - 5 * MIN, title: "Coupon rules report" } } }),
    steps: async (p) => { await p.getByTestId("artifact-preview-toggle").first().click({ timeout: 3000 }).catch(() => {}); await settle(p, 800); },
  },
  "session-pane-back-panel": {
    scene: chat(BASE, { replies: settingsWith({ back: { marks: { [ID]: [{ partId: "a1", at: NOW - 2 * MIN, title: "I can add coupon codes in two steps.", lastLine: "the error message of an expired code.", prompt: "Add coupon codes to the checkout.", note: "Check the expiry rule", remindMs: 30 * MIN, remindAt: NOW + 28 * MIN }] } } }) }),
    steps: async (p) => { await settle(p, 800); },
  },
  "session-pane-selection-menu": { scene: chat(BASE), steps: select("throws when the code has expired"), desktopOnly: true },
};

/** Contract of harness/scenes.ts: the scenes of this file by name. */
export const scenes = sceneOf(states);
