// @module-tag user-visible
// Ported from packages/web/src/question.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { h, renderToStaticMarkup } from "@/lib/test-root.svelte.ts";
import { describe, expect, it } from "vitest";
import type { Event, Part, Question } from "@claude-ui/protocol";
import QuestionMarker from "./question-question-marker.svelte";
import QuestionPanel from "./question.svelte";
import { answerList, answerText } from "@web/question-logic.ts";
import { applyEvent, emptySession, pendingQuestion, type QuestionRequest } from "@web/store.ts";

const manager: Question = {
  question: "Which package manager?",
  header: "Manager",
  options: [
    { label: "npm", description: "Default" },
    { label: "pnpm", description: "Faster" },
  ],
  multiSelect: false,
};
const features: Question = { ...manager, question: "Which features?", header: "Features", multiSelect: true };
const request = (over: Partial<QuestionRequest> = {}): QuestionRequest => ({
  type: "question",
  id: "q1",
  requestId: "q1",
  toolUseId: "t1",
  questions: [manager, features],
  settled: false,
  ...over,
});

describe("answerList", () => {
  it("lists the chosen labels in option order, then the Other text; a label holding the separator stays one entry", () => {
    const q: Question = { ...features, options: [{ label: "pnpm", description: "" }, { label: "npm, yarn", description: "" }] };
    expect(answerList(q, { chosen: ["npm, yarn", "pnpm"], other: " bun " })).toEqual(["pnpm", "npm, yarn", "bun"]);
    expect(answerList(manager, { chosen: [], other: " " })).toEqual([]);
  });
});

describe("answerText", () => {
  it("is the chosen labels in option order, with the Other text last, joined with ', '", () => {
    expect(answerText(manager, { chosen: ["pnpm"], other: undefined })).toBe("pnpm");
    expect(answerText(manager, { chosen: [], other: "  yarn " })).toBe("yarn");
    expect(answerText(features, { chosen: ["pnpm", "npm"], other: "bun" })).toBe("npm, pnpm, bun");
  });

  it("is empty when nothing is chosen or Other is blank", () => {
    expect(answerText(manager, { chosen: [], other: undefined })).toBe("");
    expect(answerText(manager, { chosen: [], other: " " })).toBe("");
  });
});

describe("QuestionPanel previews", () => {
  it("renders the question and every option's preview as Markdown, side by side, each with its option's label", () => {
    const q: Question = { ...manager, question: "Pick **one**", options: [{ label: "A", description: "", preview: "_alpha_" }, { label: "B", description: "", preview: "_beta_" }, { label: "C", description: "" }] };
    const html = renderToStaticMarkup(h(QuestionPanel, { part: request({ questions: [q] }), onAnswer: () => {} }));
    expect(html).toMatch(/data-streamdown="strong">one</);
    expect(html.match(/data-testid="question-preview"/g)).toHaveLength(2);
    expect(html).toMatch(/>alpha<\/em>/);
    expect(html).toMatch(/>beta<\/em>/);
    expect(html).toContain("grid-cols-2");
    // Above the options, so they compare without scrolling past the list.
    expect(html.indexOf("question-previews")).toBeLessThan(html.indexOf('type="radio"'));
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
  });

  
});

describe("pendingQuestion", () => {
  it("is the oldest unsettled question, cleared by its settlement event", () => {
    const ev = (seq: number, part: Part): Event => ({ type: "event", sessionId: "s", seq, part });
    let s = applyEvent(emptySession(), ev(1, request()));
    expect(pendingQuestion(s)?.id).toBe("q1");
    s = applyEvent(s, ev(2, request({ settled: true, answers: {} })));
    expect(pendingQuestion(s)).toBeUndefined();
  });
});
