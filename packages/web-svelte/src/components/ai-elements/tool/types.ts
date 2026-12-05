import type { DynamicToolUIPart, ToolUIPart } from "ai";

export type ToolPart = ToolUIPart | DynamicToolUIPart;
export type ToolState = ToolPart["state"];

/** Row trigger classes: 32px rows like OpenCode, 44px on touch screens. */
export const toolRowClass =
  "group/row flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-sm hover:bg-muted/50 pointer-coarse:min-h-11";
