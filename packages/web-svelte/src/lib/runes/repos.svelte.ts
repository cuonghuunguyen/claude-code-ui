// Replaces useRepos (repos-react.ts).
import type { GitRepo, GitReposResult } from "@claude-ui/protocol";
import type { connect, RequestError } from "@web/client.ts";

type Client = ReturnType<typeof connect>;

/**
 * `git.repos` of `cwd`. undefined while unknown; null when the daemon cannot answer with a list (an older daemon replies without
 * `repos`, or the request fails); else the list. Asks again when `cwd`, the connection, `seq`, `fresh` or the open files change.
 */
export function repos(client: () => Client | undefined, cwd: () => string | undefined, o: () => { connected: boolean; openFiles: string[]; seq: number; fresh: number }): { readonly repos: GitRepo[] | null | undefined; readonly truncated: GitReposResult["truncated"] | undefined } {
  let state = $state.raw<{ cwd?: string; repos: GitRepo[] | null; truncated?: GitReposResult["truncated"] }>({ repos: null });
  const filesKey = $derived([...o().openFiles].sort().join("\0"));
  // Deriveds: a new `openFiles` array with the same files must not ask again (only `filesKey` counts).
  const connected = $derived(o().connected);
  const seq = $derived(o().seq);
  const freshStamp = $derived(o().fresh);
  let lastFresh = o().fresh;
  $effect(() => {
    const c = client();
    const dir = cwd();
    void seq;
    const key = filesKey;
    if (!c || !dir || !connected) return;
    let live = true;
    const fresh = freshStamp !== lastFresh;
    lastFresh = freshStamp;
    const files = key ? key.split("\0").slice(0, 50) : [];
    c.request<GitReposResult>({ type: "git.repos", cwd: dir, ...(files.length && { openFiles: files }), ...(fresh && { fresh: true as const }) }).then(
      (r) => live && (state = { cwd: dir, repos: Array.isArray(r?.repos) ? r.repos : null, ...(r?.truncated && { truncated: r.truncated }) }),
      (e: RequestError) => live && (state = { cwd: dir, repos: e.code === "cwd_not_allowed" ? [] : null }),
    );
    return () => void (live = false);
  });
  return {
    get repos() {
      const dir = cwd();
      return !dir ? undefined : state.cwd === dir ? state.repos : undefined;
    },
    get truncated() {
      const dir = cwd();
      return dir && state.cwd === dir ? state.truncated : undefined;
    },
  };
}
