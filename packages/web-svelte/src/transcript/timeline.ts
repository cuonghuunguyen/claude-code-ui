// Pure helpers of timeline.svelte and its parts (React: App.tsx next to Timeline, PartView, CompactionDivider; pasted-text.tsx for pastedBlockId).
import type { SessionView, TimelineItem } from "@web/store.ts";
import type { SignalItem } from "@web/signal.ts";

/** The result part of a tool call (`<toolUseId>:result`). */
export const resultOf = (view: SessionView, call: { toolUseId: string }) => {
  const p = view.parts.get(`${call.toolUseId}:result`);
  return p?.type === "tool_result" ? p : undefined;
};

/** Key of an item of the (signal) timeline. */
export const timelineKey = (item: SignalItem | TimelineItem) => (item.kind === "part" ? item.part.id : item.id);

/** Id of block `index` of a user message: its text, not the part id, because the pending bubble and its echo have different part ids and the same text (pasted-text.tsx). */
export function pastedBlockId(text: string, index: number): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) + text.charCodeAt(i)) | 0;
  return `${text.length}:${h >>> 0}:${index}`;
}

// Ids of compaction summaries the user opened, kept outside the component so an item leaving the rendered window keeps its open summary (React `useExpanded`).
const expanded = new Set<string>();
export const isExpanded = (id: string) => expanded.has(id);
export const setExpanded = (id: string, open: boolean) => void (open ? expanded.add(id) : expanded.delete(id));

// Ids of pasted blocks the user opened (pasted-text.tsx `expanded`).
const pastedOpen = new Set<string>();
export const isPastedOpen = (id: string) => pastedOpen.has(id);
export const setPastedOpen = (id: string, open: boolean) => void (open ? pastedOpen.add(id) : pastedOpen.delete(id));
