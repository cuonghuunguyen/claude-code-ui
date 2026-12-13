// Replaces useCommitMenu (git-commit-menu.tsx). Reactive arguments are getters.
import type { GitCommitMenu, GitCommitMenuResult } from "@claude-ui/protocol";
import type { RequestError } from "@web/client.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { Client } from "./git-branch-menu.types";

/** `git.commitMenu` of `hash` (`hard`: with the lost-files preview); `menu` undefined while loading. */
export function commitMenu(client: () => Client, cwd: () => string, exact: () => boolean, hash: () => string, hard: () => boolean, enabled: () => boolean = () => true): { readonly menu?: GitCommitMenu; readonly error?: string } {
  let state = $state.raw<{ menu?: GitCommitMenu; error?: string }>({});
  $effect(() => {
    const c = client();
    const dir = cwd();
    const ex = exact();
    const h = hash();
    const hd = hard();
    if (!enabled()) return;
    let live = true;
    state = {};
    c.request<GitCommitMenuResult>({ type: "git.commitMenu", cwd: dir, ...(ex && { exact: true as const }), hash: h, ...(hd && { hard: true as const }) }).then(
      (r) => live && (state = r.commitMenu ? { menu: r.commitMenu } : { error: t("sidebar.git.notRepo") }),
      (e: RequestError) => live && (state = { error: e.message || t("sidebar.git.failed") }),
    );
    return () => void (live = false);
  });
  return {
    get menu() {
      return state.menu;
    },
    get error() {
      return state.error;
    },
  };
}
