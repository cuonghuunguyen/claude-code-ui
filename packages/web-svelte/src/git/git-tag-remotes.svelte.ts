// Replaces useTagRemotes (git-tag.tsx): `git.tag` of `name` (the local tag and the configured remotes), then one `git.tagRemote` per remote in parallel.
// Call during component init (it registers an effect). Arguments are getters.
import type { GitTagInfo, GitTagRemoteResult, GitTagResult } from "@claude-ui/protocol";
import type { connect, RequestError } from "@web/client.ts";
import { t } from "@web/i18n.ts";

type Client = ReturnType<typeof connect>;
export type RemoteState = { state: "checking" } | { state: "has"; hash: string } | { state: "absent" } | { state: "error"; reason: string };
type TagRemotes = { tag?: GitTagInfo; error?: string; remotes: Record<string, RemoteState> };

export function tagRemotes(client: () => Client, cwd: () => string, exact: () => boolean, name: () => string): TagRemotes {
  let s = $state<TagRemotes>({ remotes: {} });
  $effect(() => {
    const [c, at, ex, tag] = [client(), cwd(), exact(), name()];
    let live = true;
    s = { remotes: {} };
    const x = ex ? { exact: true as const } : {};
    const put = (remote: string, r: RemoteState) => live && (s = { ...s, remotes: { ...s.remotes, [remote]: r } });
    c.request<GitTagResult>({ type: "git.tag", cwd: at, ...x, name: tag }).then(
      (r) => {
        if (!live) return;
        if (!r.tag) return void (s = { error: t("sidebar.git.notRepo"), remotes: {} });
        const info = r.tag;
        s = { tag: info, remotes: Object.fromEntries(info.remotes.map((remote) => [remote, { state: "checking" } as RemoteState])) };
        for (const remote of info.remotes)
          c.request<GitTagRemoteResult>({ type: "git.tagRemote", cwd: at, ...x, name: tag, remote }).then(
            (rr) => put(remote, rr.remoteTag?.hash ? { state: "has", hash: rr.remoteTag.hash } : { state: "absent" }),
            (e: RequestError) => put(remote, { state: "error", reason: (e.message || t("sidebar.git.failed")).split("\n")[0]! }),
          );
      },
      (e: RequestError) => live && (s = { error: e.message || t("sidebar.git.failed"), remotes: {} }),
    );
    return () => void (live = false);
  });
  return {
    get tag() {
      return s.tag;
    },
    get error() {
      return s.error;
    },
    get remotes() {
      return s.remotes;
    },
  };
}
