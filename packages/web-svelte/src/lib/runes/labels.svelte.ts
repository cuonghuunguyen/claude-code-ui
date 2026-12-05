// Replaces useLabels (labels-react.ts).
import { getLabels, subscribeLabels } from "@web/labels.ts";
import { external } from "../external.svelte.ts";

export const labels = () => external(subscribeLabels, getLabels);
