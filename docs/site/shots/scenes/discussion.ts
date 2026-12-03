// Discussion mode: a reply with two Points (one done with its outcome, one open) and the banner with End discussion.
import type { Discussion } from "@claude-ui/protocol";
import type { Scene } from "../scene.ts";
import { SETTINGS } from "../defaults.ts";
import { assistantText, DEMO, MIN, NOW, session, userText } from "../demo.ts";

const ID = "5d1c2a10-6f3e-4b7a-9a41-0c2b7e8f1a01";
const REPLY = [
  "I can add coupon codes in two steps.",
  "First, `applyCoupon` takes a percentage off the cart total and throws when the code has expired.",
  "Second, the checkout form shows the new total and the error message of an expired code.",
].join("\n\n");

const discussion: Discussion = {
  id: "d1",
  partId: "a1",
  at: NOW - 3 * MIN,
  title: "I can add coupon codes in two steps.",
  state: "active",
  points: [
    {
      id: "p1",
      at: NOW - 3 * MIN,
      anchor: { quote: "throws when the code has expired", prefix: "off the cart total and ", suffix: "." },
      sessionId: "aaaaaaaa-1111-4b7a-9a41-0c2b7e8f1a01",
      title: "Should it throw or return an error value?",
      status: "done",
      outcome: "Return a result object, do not throw.\nThe form reads its message.",
      outcomeAt: NOW - 2 * MIN,
    },
    {
      id: "p2",
      at: NOW - 2 * MIN,
      anchor: { quote: "shows the new total", prefix: "Second, the checkout form ", suffix: " and the error" },
      sessionId: "bbbbbbbb-2222-4b7a-9a41-0c2b7e8f1a02",
      title: "Where does the discount show?",
      status: "open",
    },
  ],
};

const sessions = [
  session(ID, { title: "Add coupon codes at checkout", lastActivity: NOW - MIN }, [
    userText("u1", "Add coupon codes to the checkout. A code takes a percentage off the cart total."),
    assistantText("a1", REPLY),
  ]),
];

export const scene: Scene = {
  hash: `#${ID}`,
  sessions,
  projects: [DEMO],
  replies: { "settings.get": { ...SETTINGS, settings: { ...SETTINGS.settings, discussion: { byOwner: { [ID]: [discussion] } } } } },
  clip: { x: 305, y: 37, width: 640, height: 560 },
};
