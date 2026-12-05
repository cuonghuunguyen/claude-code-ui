import { useSyncExternalStore } from "react";
import { remoteOpOf, subscribeRemoteOps, type RemoteOpState } from "./git-remote-ops.ts";

export const useRemoteOp = (path: string): RemoteOpState => useSyncExternalStore(subscribeRemoteOps, () => remoteOpOf(path));
