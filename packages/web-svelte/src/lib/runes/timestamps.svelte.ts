import { loadTimestamps, subscribeTimestamps } from "@web/timestamps.ts";
import { external } from "../external.svelte.ts";

/** Whether this browser shows the time of each prompt (Settings > Timeline > Show timestamps, `/timestamps`). One shared subscription: many rows read it. */
export const timestampsShown = external(subscribeTimestamps, loadTimestamps);
