// Pure parts of the question panel (no React): shared by question.tsx and the Svelte port.
import type { InputError, Question } from "@claude-ui/protocol";

/** `other`: the Other free text, undefined while Other is not chosen. */
export type Choice = { chosen: string[]; other?: string };

/** The answer Claude gets: chosen labels in option order, then the Other text, joined with ", " (the SDK's multi-select format). */
export function answerText(q: Question, { chosen, other }: Choice): string {
  const labels = q.options.map((o) => o.label).filter((l) => chosen.includes(l));
  let text = other?.trim();
  // A date-time input holds the local value; the answer is RFC 3339 (UTC, no fraction).
  if (text && q.input?.type === "date-time") {
    const at = new Date(text);
    text = Number.isNaN(at.getTime()) ? text : at.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  return [...labels, ...(text ? [text] : [])].join(", ");
}

/** The same answer as a list for an Engine that needs the structure: chosen labels in option order, then the Other text. */
export function answerList(q: Question, { chosen, other }: Choice): string[] {
  const text = other?.trim();
  return [...q.options.map((o) => o.label).filter((l) => chosen.includes(l)), ...(text ? [text] : [])];
}

/** The pre-filled choice of a question: its `default` as chosen labels, else as the free text. */
export function initial(q: Question): Choice {
  if (q.default === undefined) return { chosen: [] };
  if (q.input?.type === "date-time") {
    // The input shows local time.
    const at = new Date(q.default);
    const pad = (n: number) => String(n).padStart(2, "0");
    return { chosen: [], other: Number.isNaN(at.getTime()) ? q.default : `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}` };
  }
  if (q.input) return { chosen: [], other: q.default };
  const labels = q.options.map((o) => o.label);
  const chosen = q.multiSelect ? labels.filter((l) => q.default!.split(", ").includes(l)) : labels.filter((l) => l === q.default);
  return chosen.length ? { chosen } : { chosen: [], other: q.default };
}

export const HTML_TYPE = { text: "text", number: "number", integer: "number", date: "date", "date-time": "datetime-local", email: "email", uri: "url" } as const;
export const STEP = { integer: 1, number: "any", "date-time": 1 } as Partial<Record<NonNullable<Question["input"]>["type"], number | string>>;
export const INPUT_MODE = { number: "decimal", integer: "numeric", email: "email", uri: "url" } as const;
export const ERROR_KEY = { number: "number", integer: "integer", minimum: "minimum", maximum: "maximum", minLength: "minLength", maxLength: "maxLength", pattern: "pattern", date: "date", "date-time": "dateTime", email: "email", uri: "uri" } as const satisfies Record<InputError["code"], string>;

/** Preview controls: only a diagram's fullscreen, so a small preview (two columns on a phone) can be read. */
export const PREVIEW_CONTROLS = { code: false, table: false, image: false, mermaid: { fullscreen: true, copy: false, download: false, panZoom: false } } as const;

