// Replaces useBranchInfo (git-branch-menu.tsx): `git.branch` of a local branch `ref`: `info` once loaded, else `error`. A remote or an unknown ref reads nothing.
import type { GitBranchInfo, GitBranchResult } from "@claude-ui/protocol";
import type { RequestError } from "@web/client.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { Client } from "./git-branch-menu.types";

export function branchInfo(client: () => Client, cwd: () => string, exact: () => boolean, ref: () => string): { readonly info?: GitBranchInfo; readonly error?: string } {
  let s = $state.raw<{ info?: GitBranchInfo; error?: string }>({});
  $effect(() => {
    const c = client();
    const dir = cwd();
    const ex = exact();
    const r0 = ref();
    s = {};
    if (!r0.startsWith("refs/heads/")) return;
    let live = true;
    c.request<GitBranchResult>({ type: "git.branch", cwd: dir, ...(ex && { exact: true as const }), ref: r0 }).then(
      (r) => live && (s = r.branch ? { info: r.branch } : { error: t("sidebar.git.notRepo") }),
      (err: RequestError) => live && (s = { error: err.message || t("sidebar.git.failed") }),
    );
    return () => void (live = false);
  });
  return {
    get info() {
      return s.info;
    },
    get error() {
      return s.error;
    },
  };
}
