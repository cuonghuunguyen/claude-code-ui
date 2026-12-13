// Replaces useDark, useColorTheme (theme-react.ts).
import { colorTheme as get, isDark, onDarkChange } from "@web/theme.ts";
import { external } from "../external.svelte.ts";

/** True while `.dark` is on <html>. */
export const dark = () => external(onDarkChange, isDark);
/** The colour theme id on <html>. */
export const colorTheme = () => external(onDarkChange, get);
