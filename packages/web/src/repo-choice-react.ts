import { useCallback, useSyncExternalStore } from "react";
import type { GitRepo } from "@claude-ui/protocol";
import { repoDir } from "./paths.ts";
import { getRepoChoice, resolveRepoChoice, setRepoChoice, subscribeRepoChoice, type RepoList, type RepoTarget } from "./repo-choice.ts";

/** The stored `rel` of the project; re-renders when it is written here or in another tab. */
export function useRepoChoice(projectKey: string | undefined): string | undefined {
  return useSyncExternalStore(
    subscribeRepoChoice,
    () => (projectKey ? getRepoChoice(projectKey) : undefined),
    () => undefined,
  );
}

/**
 * The selected repository of a pane. `target`: undefined while the list is unknown (the pane asks `git.status` itself), null without a
 * usable repository, else where git requests go. Never writes: an unresolvable stored choice is kept.
 */
export function useSelectedRepo(repos: RepoList | undefined, cwd: string): { repo?: GitRepo; target: RepoTarget | null | undefined; choose: (rel: string) => void } {
  const stored = useRepoChoice(repos?.projectKey);
  const key = repos?.projectKey;
  const choose = useCallback((rel: string) => key !== undefined && setRepoChoice(key, rel), [key]);
  const list = repos?.list;
  if (!list) return { target: undefined, choose };
  const repo = resolveRepoChoice(list, stored);
  return { repo, target: repo ? { path: repo.path, dir: repoDir(cwd, repo.rel) } : null, choose };
}
