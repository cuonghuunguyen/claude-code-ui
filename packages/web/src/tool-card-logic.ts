// Pure helpers of the tool cards, shared by tool-card.tsx and the Svelte port.
import { isPromptImage, type Part, type ToolStatus } from "@claude-ui/protocol";
import type { ToolUIPart } from "ai";
import { t as tr } from "./i18n.ts";
import { fileSize } from "./files.ts";
import { diffStats, filePath } from "./tools.ts";
import type { ViewerTarget } from "./viewer.ts";

export type ToolResult = Extract<Part, { type: "tool_result" }>;

export const STATE: Record<ToolStatus, ToolUIPart["state"]> = {
  pending: "input-streaming",
  running: "input-available",
  done: "output-available",
  error: "output-error",
  denied: "output-denied",
  stopped: "output-denied",
};
/** Labels that differ from the state's own. */
export const label = (status: ToolStatus) => (status === "stopped" ? tr("session.toolCard.stopped") : undefined);

/** Base64 content block of a tool result (Read of an image or PDF): the data is not text, so cards show it as an image or one line. */
export const mediaBlock = (b: unknown) => {
  const { type, source } = (b ?? {}) as { type?: unknown; source?: { type?: unknown; data?: unknown; media_type?: unknown; bytes?: unknown } };
  if (type !== "image" && type !== "document") return;
  const media = typeof source?.media_type === "string" ? source.media_type : type;
  // `omitted`: a snapshot or page left the data out (GH-274); it loads on demand.
  if (source?.type === "omitted" && typeof source.bytes === "number") return { media, size: fileSize(source.bytes), src: undefined, omitted: true };
  if (typeof source?.data !== "string") return;
  return { media, size: fileSize(Math.floor((source.data.length * 3) / 4)), src: type === "image" && isPromptImage(media) ? `data:${media};base64,${source.data}` : undefined, omitted: false };
};
const note = (b: unknown) => {
  const m = mediaBlock(b);
  return m && `[${m.media}, ${m.size}]`;
};
/** The output with each base64 block replaced by its one-line note. */
export const redact = (output: unknown) => (Array.isArray(output) ? output.map((b) => note(b) ?? b) : output);

// The CLI wraps a tool's error message in <tool_use_error> tags.
export const text = (output: unknown) =>
  typeof output === "string" ? output.replace(/^<tool_use_error>([\s\S]*?)\s*<\/tool_use_error>$/, "$1") : JSON.stringify(redact(output), null, 2);

/** A string field of a tool input, "" when absent or not a string. */
export const field = (input: unknown, key: string) => {
  const v = (input as Record<string, unknown> | null)?.[key];
  return typeof v === "string" ? v : "";
};

/** Image/document blocks of a result with their index in the output (session.media names a payload by it). */
export const mediaOf = (result?: ToolResult) => (Array.isArray(result?.output) ? result.output.flatMap((b, index) => { const m = mediaBlock(b); return m ? [{ ...m, index }] : []; }) : []);

export const openLabel = (target: ViewerTarget, stats: { added: number; removed: number } | undefined, cwd: string) => {
  if (target.kind === "plan") return tr("session.permission.openPlanViewer");
  const name = target.kind === "file" ? filePath(target.path, cwd).name : target.kind === "diff" ? filePath(field(target.call.input, "file_path"), cwd).name : "";
  return target.kind === "diff" && stats ? tr("session.toolCard.openDiff", { name, added: stats.added, removed: stats.removed }) : target.kind === "file" ? tr("session.toolCard.openFile", { name }) : tr("session.toolCard.openViewer", { name });
};

export const OPEN_CLASS =
  "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info group-hover/head:opacity-100 group-has-[[data-panel-open]]/head:opacity-100 max-md:size-11 pointer-coarse:size-11 pointer-coarse:opacity-100";
export const PANEL_BUTTON =
  "flex h-7 cursor-pointer items-center rounded-md border px-2 text-xs font-medium text-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info disabled:cursor-default disabled:opacity-50 max-md:min-h-11 pointer-coarse:min-h-11";
export const LINK = "inline-flex min-h-11 items-center break-all text-foreground text-xs underline md:min-h-0";

/** Rows the unified diff will have: changed lines plus up to 3 context lines around them (never more than both sides together). */
export function skeletonRows(tool: string, input: unknown, files: { oldFile: { contents: string }; newFile: { contents: string } }) {
  const both = lineCount(files.oldFile.contents) + lineCount(files.newFile.contents);
  const s = diffStats(tool, input);
  return s ? Math.min(both, s.added + s.removed + 6) : both;
}
const lineCount = (s: string) => (s ? s.split("\n").length - (s.endsWith("\n") ? 1 : 0) : 0);

export const MAX_LINES = 20;
