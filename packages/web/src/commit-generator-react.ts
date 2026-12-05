import { useSyncExternalStore } from "react";
import { getCommitGeneratorState, subscribeCommitGenerator } from "./commit-generator.ts";

export const useCommitGeneratorState = () => useSyncExternalStore(subscribeCommitGenerator, getCommitGeneratorState);
