// Replaces useChangesFocus (changes-focus-react.ts).
import { changesFocus as get, subscribe } from "@web/changes-focus.ts";
import { external } from "../external.svelte.ts";

export const changesFocus = () => external(subscribe, get);
