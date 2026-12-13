// The shell state for the render files of src/shell: set by app-root.svelte, read at init by the files below it.
import { context } from "@/lib/context";
import type { App } from "./app-types.ts";

export const AppContext = context<App>("App");
/** The shell state; the root sets it before anything renders. */
export const useApp = (): App => AppContext.get()!;
