import type { GitRepo } from "@claude-ui/protocol";
import { resolveRepoChoice } from "./repo-choice.ts";

export type { RepoTarget } from "./repo-choice.ts";

export { repoDir } from "./paths.ts";

/** The project's default repository: the cwd's own, else the first root the daemon may read. The Graph shows it until it gets the selector. */
export const defaultRepo = (repos: GitRepo[]): GitRepo | undefined => resolveRepoChoice(repos, undefined);
