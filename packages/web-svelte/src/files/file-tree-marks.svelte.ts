// The git marks of the file tree (React: the marks effect of file-tree.tsx). Read while the tree is on screen in a git work tree; a failed read or a plain directory shows none.
// One `git.diff` per readable listed repository (at most 4 in flight over all runs); each reply draws at once, the previous marks of a repository stay until its reply.
import type { GitDiffResult, GitRepo } from "@claude-ui/protocol";
import { untrack } from "svelte";
import { gitRows, createLimiter } from "@web/git-changes.ts";
import { gitMarks, repoMarks, type RepoRead } from "@web/file-tree-model.ts";
import { repoDir } from "@web/paths.ts";
import type { Client } from "./file-tree.types.ts";

type Marks = ReturnType<typeof gitMarks>;

export function treeMarks(o: { client: () => Client; cwd: () => string; visible: () => boolean; gitStamp: () => string | undefined; reloadKey: () => number; gitNudge: () => number; repoList: () => GitRepo[] | undefined }) {
  let marks = $state.raw<Marks>();
  let reads = new Map<string, RepoRead>();
  const limiter = createLimiter(4);
  const listKey = $derived(
    o
      .repoList()
      ?.map((r) => `${r.path}\0${r.rel}\0${r.outsideRoots ? 1 : 0}`)
      .join("\n"),
  );

  // One derived value for every trigger: a prop that is set again to the same value (a parent's rerender) does not read the marks again.
  const trigger = $derived(JSON.stringify([o.visible(), o.gitStamp(), o.cwd(), o.reloadKey(), o.gitNudge(), listKey]));

  $effect(() => {
    void trigger;
    const [visible, gitStamp, cwd] = untrack(() => [o.visible(), o.gitStamp(), o.cwd()]);
    if (!visible || gitStamp === undefined) return void ((reads = new Map()), (marks = undefined));
    let live = true;
    let frame = 0;
    const timer = setTimeout(() => {
      const client = o.client();
      const repoList = o.repoList();
      if (!repoList) {
        reads = new Map();
        return void client
          .request<GitDiffResult>({ type: "git.diff", cwd, base: "head" })
          .then((r) => live && (marks = r.diff ? gitMarks(gitRows(r.diff, cwd), cwd) : undefined))
          .catch(() => live && (marks = undefined));
      }
      const targets = repoList.filter((r) => !r.outsideRoots);
      const tops = repoList.map((r) => repoDir(cwd, r.rel));
      const next = new Map<string, RepoRead>();
      for (const r of targets) {
        const prev = reads.get(r.path);
        if (prev) next.set(r.path, prev);
      }
      reads = next;
      if (!targets.length) return void (marks = undefined);
      // Replies of one frame merge once.
      const draw = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (live) marks = repoMarks([...next.values()], tops, cwd);
        });
      };
      for (const r of targets)
        void limiter(
          () => live,
          async () => {
            const dir = repoDir(cwd, r.rel);
            const rows = await client
              .request<GitDiffResult>({ type: "git.diff", cwd: r.path, base: "head", exact: true })
              .then((res) => (res.diff ? gitRows(res.diff, dir) : []))
              .catch(() => []);
            if (!live) return;
            next.set(r.path, { dir, rows });
            draw();
          },
        );
    }, 300);
    return () => ((live = false), clearTimeout(timer), cancelAnimationFrame(frame));
  });

  return {
    get current() {
      return marks;
    },
  };
}
