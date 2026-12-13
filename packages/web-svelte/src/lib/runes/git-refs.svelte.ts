// Replaces useRefsStamp (git-refs-react.ts).
import { refsOf, subscribeRefs } from "@web/git-refs.ts";
import { external } from "../external.svelte.ts";

export const refsStamp = (cwd: () => string) => external(subscribeRefs, () => refsOf(cwd()));
