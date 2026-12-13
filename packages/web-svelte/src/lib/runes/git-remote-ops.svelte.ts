// Replaces useRemoteOp (git-remote-ops-react.ts).
import { remoteOpOf, subscribeRemoteOps } from "@web/git-remote-ops.ts";
import { external } from "../external.svelte.ts";

export const remoteOp = (path: () => string) => external(subscribeRemoteOps, () => remoteOpOf(path()));
