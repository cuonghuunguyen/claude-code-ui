// Replaces useRepoChoice, useSelectedRepo (repo-choice-react.ts).
import type { GitRepo } from "@claude-ui/protocol";
import { repoDir } from "@web/paths.ts";
import { getRepoChoice, resolveRepoChoice, setRepoChoice, subscribeRepoChoice, type RepoList, type RepoTarget } from "@web/repo-choice.ts";
import { external } from "../external.svelte.ts";

/** The stored `rel` of the project; follows a write here or in another tab. */
export const repoChoice = (projectKey: () => string | undefined) =>
  external(subscribeRepoChoice, () => {
    const k = projectKey();
    return k ? getRepoChoice(k) : undefined;
  });

/**
 * The selected repository of a pane. `target`: undefined while the list is unknown, null without a usable repository, else where git requests go.
 * Never writes: an unresolvable stored choice is kept.
 */
export function selectedRepo(repos: () => RepoList | undefined, cwd: () => string): { readonly repo: GitRepo | undefined; readonly target: RepoTarget | null | undefined; choose: (rel: string) => void } {
  const stored = repoChoice(() => repos()?.projectKey);
  const resolved = $derived.by(() => {
    const list = repos()?.list;
    if (!list) return { target: undefined as RepoTarget | null | undefined };
    const repo = resolveRepoChoice(list, stored.current);
    return { repo, target: repo ? { path: repo.path, dir: repoDir(cwd(), repo.rel) } : null };
  });
  return {
    get repo() {
      return resolved.repo;
    },
    get target() {
      return resolved.target;
    },
    choose: (rel) => {
      const key = repos()?.projectKey;
      if (key !== undefined) setRepoChoice(key, rel);
    },
  };
}
