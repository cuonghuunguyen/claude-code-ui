import { useSyncExternalStore } from "react";
import { colorTheme, isDark, onDarkChange } from "./theme.ts";
import type { ThemeId } from "./themes.ts";

/** True while `.dark` is on <html>: for components that theme themselves (diffs). */
export const useDark = () => useSyncExternalStore(onDarkChange, isDark, () => false);

/** The colour theme id on <html>: for components that hand colours to a library (diffs, terminal). */
export const useColorTheme = () => useSyncExternalStore(onDarkChange, colorTheme, () => "default" as ThemeId);
