import type { FileDiffOptions } from "@pierre/diffs";
import { DIFF_THEMES } from "./code-palette.ts";

// themeType follows the app theme (`.dark` on <html>), not the OS: "system" would ignore the theme toggle.
export const DIFF_OPTIONS: FileDiffOptions<undefined, undefined> = {
  diffStyle: "unified",
  theme: DIFF_THEMES,
  overflow: "wrap",
};
