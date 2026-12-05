import { context } from "@/lib/context";
import type { StickToBottom } from "@/lib/stick-to-bottom.svelte";

/** The `use-stick-to-bottom` context of the nearest `Conversation`. */
export const StickToBottomContext = context<StickToBottom>("StickToBottom");
