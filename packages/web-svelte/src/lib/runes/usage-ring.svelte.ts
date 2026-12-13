// Replaces useUsageRing (usage-ring-react.ts).
import { loadUsageRing, subscribeUsageRing } from "@web/usage-ring.ts";
import { external } from "../external.svelte.ts";

export const usageRing = () => external(subscribeUsageRing, loadUsageRing);
