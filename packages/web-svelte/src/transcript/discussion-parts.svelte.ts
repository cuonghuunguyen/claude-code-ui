import { lazyModule } from "@/lib/runes/lazy-module.svelte";

/** The Discussion components (discussion-parts.ts), loaded on first use. */
export const discussionParts = lazyModule(() => import("./discussion-parts.ts"));
