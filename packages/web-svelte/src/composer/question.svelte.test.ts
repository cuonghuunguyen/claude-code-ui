// @module-tag user-visible
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Question } from "@claude-ui/protocol";
import type { QuestionRequest } from "@web/store.ts";
import QuestionPanel from "./question.svelte";
import QuestionMarker from "./question-question-marker.svelte";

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
const text = (question: string, extra: Partial<Question> = {}): Question => ({ question, header: question, options: [], multiSelect: false, ...extra });
const yesNo = [
  { label: "Yes", description: "" },
  { label: "No", description: "" },
];
const request = (questions: Question[] = [manager, features], over: Partial<QuestionRequest> = {}): QuestionRequest => ({ type: "question", id: "q1", requestId: "q1", toolUseId: "t1", questions, settled: false, ...over });

let cleanup = () => {};
afterEach(() => cleanup());
async function render(component: typeof QuestionPanel | typeof QuestionMarker, props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(component as never, { target, props });
  cleanup = () => (unmount(app), target.remove());
  await tick();
  return target;
}
const panel = (part: QuestionRequest, extra: Record<string, unknown> = {}) => {
  const onAnswer = vi.fn();
  return render(QuestionPanel, { part, onAnswer, ...extra }).then((el) => ({ el, onAnswer }));
};
const input = (el: HTMLElement) => el.querySelector<HTMLInputElement>("input:not([type=radio]):not([type=checkbox])")!;
const type = (node: HTMLInputElement, value: string) => {
  node.value = value;
  flushSync(() => node.dispatchEvent(new Event("input", { bubbles: true })));
};
const blur = (node: HTMLElement) => flushSync(() => void node.dispatchEvent(new FocusEvent("blur")));
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === label) as HTMLButtonElement | undefined;
const click = (node: HTMLElement) => flushSync(() => void node.click());
const submit = (el: HTMLElement) => flushSync(() => void el.querySelector("form")!.requestSubmit());

describe("QuestionPanel", () => {
  it("is an OpenCode dock: one question per page with option cards plus a free answer; radios for single select", async () => {
    const { el } = await panel(request(), { onDismiss: () => {} });
    for (const t of ["Manager", "1 of 2 questions", "Which package manager?", "Select one answer", "npm", "Default", "pnpm", "Faster", "Type your own answer"]) expect(el.textContent).toContain(t);
    expect(el.textContent).not.toContain("Which features?");
    expect(el.querySelectorAll('input[type="radio"]')).toHaveLength(3);
    expect(button(el, "Dismiss")).toBeDefined();
    expect(button(el, "Next")!.disabled).toBe(true);
  });

  it("is bounded by the dynamic viewport and scrolls its options; Dismiss, Back and Next/Submit stay outside the scroller", async () => {
    const { el } = await panel(request(), { onDismiss: () => {} });
    expect(el.querySelector("form")!.className).toContain("max-h-[60dvh]");
    const scroller = el.querySelector("fieldset")!.parentElement!;
    expect(scroller.className).toMatch(/overflow-y-auto.*overscroll-contain/);
    expect(scroller.contains(button(el, "Dismiss")!)).toBe(false);
  });

  it("renders the question and every option's preview as Markdown, side by side, above the options", async () => {
    const q: Question = { ...manager, question: "Pick **one**", options: [{ label: "A", description: "", preview: "_alpha_" }, { label: "B", description: "", preview: "_beta_" }, { label: "C", description: "" }] };
    const { el } = await panel(request([q]));
    await tick();
    expect(el.querySelector('[data-testid="question-text"] [data-streamdown="strong"]')?.textContent).toBe("one");
    expect(el.querySelectorAll('[data-testid="question-preview"]')).toHaveLength(2);
    expect([...el.querySelectorAll("em")].map((e) => e.textContent)).toEqual(["alpha", "beta"]);
    expect(el.querySelector('[data-testid="question-previews"]')!.className).toContain("grid-cols-2");
    const grid = el.querySelector('[data-testid="question-previews"]')!;
    expect(grid.compareDocumentPosition(el.querySelector('input[type="radio"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(el.querySelectorAll('button[aria-pressed="false"]')).toHaveLength(2);
  });

  it("no preview: no preview grid", async () => {
    expect((await panel(request())).el.querySelector('[data-testid="question-previews"]')).toBeNull();
  });
});

describe("QuestionMarker", () => {
  it.each([
    [request(), "Waiting for an answer"],
    [request([manager, features], { settled: true, answers: { "Which package manager?": "pnpm", "Which features?": "npm, bun" } }), "Manager: pnpm · Features: npm, bun"],
    [request([manager, features], { settled: true }), "Cancelled"],
  ])("shows the question state in the timeline", async (part, label) => {
    expect((await render(QuestionMarker, { part })).textContent).toContain(label);
  });
});

describe("typed answers and conditions", () => {
  it("a date question is a date input and Submit waits for a valid date", async () => {
    const { el, onAnswer } = await panel(request([text("Due", { input: { type: "date" } })]));
    expect(input(el).type).toBe("date");
    expect(button(el, "Submit")!.disabled).toBe(true);
    type(input(el), "2026-12-01");
    expect(button(el, "Submit")!.disabled).toBe(false);
    submit(el);
    expect(onAnswer).toHaveBeenCalledWith({ Due: "2026-12-01" }, { Due: ["2026-12-01"] });
  });

  it("a pattern error shows after blur, with the field marked invalid, and Submit stays disabled", async () => {
    const { el } = await panel(request([text("Code", { input: { type: "text", pattern: "^[A-Z]{3}$" } })]));
    type(input(el), "ab");
    expect(el.querySelector("[role=alert]")).toBeNull();
    blur(input(el));
    expect(el.querySelector("[role=alert]")!.textContent).toBe("Does not match the required format");
    expect(input(el).getAttribute("aria-invalid")).toBe("true");
    expect(button(el, "Submit")!.disabled).toBe(true);
    type(input(el), "ABC");
    expect(button(el, "Submit")!.disabled).toBe(false);
  });

  it("a conditional question is no page and is not sent while its condition fails; it becomes a page when the answer matches", async () => {
    const { el, onAnswer } = await panel(request([text("Deploy", { options: yesNo }), text("Where", { input: { type: "text" }, when: [{ question: "Deploy", op: "eq", value: "Yes" }] })]));
    expect(el.textContent).toContain("1 of 1 questions");
    click(el.querySelector<HTMLInputElement>("input[type=radio]")!);
    expect(el.textContent).toContain("1 of 2 questions");
    expect(button(el, "Next")).toBeDefined();
    click(el.querySelectorAll<HTMLInputElement>("input[type=radio]")[1]!);
    expect(el.textContent).toContain("1 of 1 questions");
    expect(button(el, "Submit")!.disabled).toBe(false);
    submit(el);
    expect(onAnswer).toHaveBeenCalledWith({ Deploy: "No" }, { Deploy: ["No"] });
  });

  it("an optional question submits empty, without its key", async () => {
    const { el, onAnswer } = await panel(request([text("Note", { optional: true, input: { type: "text" } }), text("Name", { input: { type: "text" } })]));
    expect(el.textContent).toContain("Optional");
    click(button(el, "Next")!);
    type(input(el), "Ada");
    submit(el);
    expect(onAnswer).toHaveBeenCalledWith({ Name: "Ada" }, { Name: ["Ada"] });
  });

  it("a date-time is sent as RFC 3339 UTC", async () => {
    const { el, onAnswer } = await panel(request([text("At", { input: { type: "date-time" } })]));
    expect(input(el).type).toBe("datetime-local");
    type(input(el), "2026-12-01T10:00:00");
    submit(el);
    const sent = onAnswer.mock.calls[0]![0].At as string;
    expect(sent).toBe(new Date("2026-12-01T10:00:00").toISOString().replace(".000Z", "Z"));
  });

  it("a question that depends on a later one is not the first page: the panel opens on the controlling question", async () => {
    const { el } = await panel(request([text("Why", { input: { type: "text" }, when: [{ question: "Kind", op: "eq", value: "Other" }] }), text("Kind", { options: [{ label: "Other", description: "" }, { label: "Bug", description: "" }] })]));
    expect(el.textContent).toContain("Kind");
    expect(el.textContent).toContain("1 of 1 questions");
    click(el.querySelector<HTMLInputElement>("input[type=radio]")!);
    expect(el.textContent).toContain("1 of 2 questions");
  });

  it("a free text next to options is checked with the field's rules, an option is not", async () => {
    const { el } = await panel(request([text("Due", { input: { type: "date" }, options: [{ label: "Today", description: "" }] })]));
    click(el.querySelector<HTMLInputElement>("input[type=radio]")!);
    expect(button(el, "Submit")!.disabled).toBe(false);
    type(el.querySelector<HTMLInputElement>("input:not([type=radio])")!, "soon");
    expect(button(el, "Submit")!.disabled).toBe(true);
  });
});
