// Replaces useMissing (point-highlights-react.ts).
import { getMissing, subscribeMissing } from "@web/point-highlights.ts";
import { external } from "../external.svelte.ts";

export const missing = () => external(subscribeMissing, getMissing);
