// Replaces useBack (back-marks-react.ts).
import { getBack, subscribeBack } from "@web/back-marks.ts";
import { external } from "../external.svelte.ts";

export const back = () => external(subscribeBack, getBack);
