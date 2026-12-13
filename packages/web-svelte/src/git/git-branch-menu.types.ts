// Copied from the React source (git-branch-menu.tsx; never import a .tsx). Owner may extend, never remove.
import type { connect, RequestError } from "@web/client.ts";
import type { OpReply } from "@web/git-remote-ops.ts";
import type { RemoteRequest } from "@web/git-requests.ts";
import type { Component, Snippet } from "svelte";

export type Client = ReturnType<typeof connect>;
export type Done = string | ((r: OpReply) => string);
export type OnRun = (msg: RemoteRequest, done: Done, running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void;
export type { Kind } from "@web/git-branch-model.ts";

/** Props of one item of a branch action list. `onClick` is the React name; `onclick` the DOM one (either works). */
export type MenuItemProps = { class?: string; disabled?: boolean; onclick?: () => void; onClick?: () => void; title?: string; "data-testid"?: string; children?: Snippet };
/** One item of a branch action list: the context menu's or the popup's own item component. */
export type MenuItem = Component<MenuItemProps>;
export type MenuSep = Component<Record<string, never>>;

/** What BranchActions needs of a branch host (the popup passes a wrapper whose actions also close the popup). */
export type BranchActionsHost = {
  readonly busy: boolean;
  checkout: (ref: string, smart?: boolean) => void;
  pick: (kind: import("@web/git-branch-model.ts").Kind, info: import("@claude-ui/protocol").GitBranchInfo) => void;
  newBranch: (at?: string, label?: string) => void;
};
