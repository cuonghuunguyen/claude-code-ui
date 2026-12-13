// Wire request shapes of the Graph tab operations (docs/spec.md "Layout"), React-free so both UIs share them.
export type Mode = "soft" | "mixed" | "hard";
export type CommitActionRequest =
  | { type: "git.undoCommit" | "git.revert" | "git.cherryPick"; cwd: string; hash: string; headRef: string; headHash: string; argv: string[]; exact?: true }
  | { type: "git.reset"; cwd: string; hash: string; mode: Mode; headRef: string; headHash: string; argv: string[]; dirty?: string; exact?: true };
export type TagRequest =
  | { type: "git.tagCreate"; cwd: string; hash: string; name: string; message?: string; sign?: boolean; argv: string[]; exact?: true }
  | { type: "git.tagDelete"; cwd: string; name: string; hash: string; argv: string[]; remotes?: { remote: string; hash: string; argv: string[] }[]; exact?: true };
export type RewordRequest = { type: "git.reword"; cwd: string; hash: string; message: string; headRef: string; headHash: string; argv: string[][]; exact?: true };
export type RemoteRequest = { type: "git.fetch"; cwd: string; exact?: true } | { type: "git.push"; cwd: string; ref: string; local: string; argv: string[]; lease?: string; tracking?: string; exact?: true } | { type: "git.pull"; cwd: string; ref: string; local: string; argv: string[]; tracking?: string; exact?: true } | { type: "git.merge" | "git.rebase"; cwd: string; ref: string; local: string; headRef: string; headHash: string; argv: string[]; exact?: true } | CommitActionRequest | { type: "git.checkout"; cwd: string; ref: string; smart?: boolean; exact?: true } | { type: "git.branchCreate"; cwd: string; name: string; at?: string; checkout?: boolean; smart?: boolean; exact?: true } | TagRequest | RewordRequest;
