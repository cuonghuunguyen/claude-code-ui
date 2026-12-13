// Replaces useKeyTipsOn (key-tips-react.ts).
import { loadKeyTips, subscribeKeyTips } from "@web/key-tips.ts";
import { external } from "../external.svelte.ts";

export const keyTipsOn = () => external(subscribeKeyTips, () => !loadKeyTips().off);
