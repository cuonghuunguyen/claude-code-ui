// Invented git history of demo-shop for the graph states (no browser imports).
import type { GitBranchInfo, GitCommitMenu } from "@claude-ui/protocol";
import { DEMO, NOW } from "../common.ts";

const h = (n: number, tail: string) => `${tail}${"0123456789abcdef".repeat(3)}`.slice(0, 40).replace(/^(.{7})/, (m) => m) && (tail + "0123456789abcdef0123456789abcdef0123456789").slice(0, 40);
export const C = {
  c1: h(1, "a1f3c9e"), c2: h(2, "b27d41a"), c3: h(3, "c3e8f05"), c4: h(4, "d49a6b2"), c5: h(5, "e5b1d7c"), c6: h(6, "f6c2e8d"),
  c7: h(7, "17d3f9e"), c8: h(8, "28e4a0f"), c9: h(9, "39f5b10"), c10: h(10, "4a06c21"), c11: h(11, "5b17d32"), c12: h(12, "6c28e43"),
};
const t = (hoursAgo: number) => Math.floor(NOW / 1000) - hoursAgo * 3600;
const P = (a: string, b: string, c: string, d: string, e: string) => [a, b, c, d, e];
void P;
const A = ["Alice Demo", "Bob Sample", "Carol Test"];

type K = keyof typeof C;
const commit = (k: K, parents: K[], author: number, hoursAgo: number, subject: string, refs: string[] = []) => ({ hash: C[k], parents: parents.map((p) => C[p]), author: A[author]!, email: `${A[author]!.split(" ")[0]!.toLowerCase()}@example.com`, time: t(hoursAgo), subject, refs });

export const COMMITS = [
  commit("c1", ["c2"], 0, 1, "Show coupon field in the cart summary", ["HEAD", "refs/heads/feature/checkout", "refs/remotes/origin/feature/checkout"]),
  commit("c2", ["c3"], 0, 3, "Validate coupon expiry date"),
  commit("c3", ["c5", "c4"], 1, 7, "Merge branch 'fix/cart-badge' into feature/checkout", ["refs/heads/fix/cart-badge"]),
  commit("c4", ["c6"], 2, 9, "Fix the cart badge count after removal"),
  commit("c5", ["c6"], 0, 11, "Add coupon codes to the cart total"),
  commit("c6", ["c7"], 1, 26, "Release 1.4.0", ["refs/heads/main", "refs/remotes/origin/main", "refs/tags/v1.4.0"]),
  commit("c7", ["c8"], 1, 30, "Upgrade the payment SDK"),
  commit("c8", ["c9"], 2, 50, "Rename ShippingForm props"),
  commit("c9", ["c10"], 0, 55, "Cache product images", ["refs/remotes/origin/develop"]),
  commit("c10", ["c11"], 1, 72, "Add the shipping cost estimate"),
  commit("c11", ["c12"], 2, 96, "Release 1.3.0", ["refs/tags/v1.3.0"]),
  commit("c12", [], 0, 120, "Initial checkout page"),
];
export const BRANCHES = ["refs/heads/feature/checkout", "refs/heads/fix/cart-badge", "refs/heads/main", "refs/remotes/origin/develop", "refs/remotes/origin/feature/checkout", "refs/remotes/origin/main"];
export const LOG = { log: { commits: COMMITS, more: false, branches: BRANCHES, head: "refs/heads/feature/checkout", refs: "demo-refs-1" } };

export const BRANCH_INFO: GitBranchInfo = {
  ref: "refs/heads/main", local: C.c6, remote: "origin", remoteRef: "refs/heads/main", tracking: "origin/main", trackingHash: C.c6, upstream: "origin/main", upstreamHash: C.c6, ahead: 0, behind: 0, isDefault: true,
  push: ["push", "origin", "main"], forcePush: ["push", "--force-with-lease", "origin", "main"], pull: ["pull", "--ff-only", "origin", "main"],
  headRef: "refs/heads/feature/checkout", headHash: C.c1, merge: ["merge", "--no-edit", "main"], rebase: ["rebase", "main"],
};
export const commitMenu = (hash: string, head: boolean): GitCommitMenu => ({
  hash, parents: 1, headRef: "refs/heads/feature/checkout", headHash: C.c1,
  revert: ["revert", "--no-edit", hash], cherryPick: ["cherry-pick", hash],
  reset: { soft: ["reset", "--soft", hash], mixed: ["reset", "--mixed", hash], hard: ["reset", "--hard", hash] },
  parent: C.c12, reword: head ? "amend" : "rebase", ...(head ? { undo: ["reset", "--soft", "HEAD~1"] } : {}),
});
export const GRAPH_REPLIES = { "git.repos": { repos: [{ path: DEMO, rel: "", kind: "main", branch: "feature/checkout" }] }, "git.log": LOG, "git.refs": { refs: "demo-refs-1" }, "git.operation": { operation: null } };
