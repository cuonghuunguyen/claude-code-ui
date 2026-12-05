// Replaces useCommitGeneratorState (commit-generator-react.ts).
import { getCommitGeneratorState, subscribeCommitGenerator } from "@web/commit-generator.ts";
import { external } from "../external.svelte.ts";

export const commitGeneratorState = () => external(subscribeCommitGenerator, getCommitGeneratorState);
