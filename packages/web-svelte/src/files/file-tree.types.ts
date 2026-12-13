// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { FsDeleteResult, FsEntry } from "@claude-ui/protocol";
import type { connect } from "@web/client.ts";
import type { Clash } from "@web/transfer.ts";

export type Client = ReturnType<typeof connect>;

export type OpenOptions = { focusEditor?: boolean; pinned?: boolean };

/** Methods of the exported handle of `file-tree.svelte` (`bind:this`; React `FileTreeHandle`). */
export type FileTreeHandle = {
  /** Lists and expands the folders above `path` (and `path` itself with `expandSelf`), scrolls its row into view and focuses it when asked. */
  reveal: (path: string, focus: boolean, expandSelf?: boolean) => Promise<void>;
  collapseAll: () => void;
  /** Lists `dir` again (for a later change of a folder's content). */
  refreshDir: (dir: string) => Promise<void>;
};

export type DeleteAsk = { entry: FsEntry; dirty: number; counting: boolean; count?: FsDeleteResult; countError?: string };

export type ClashAsk = { name: string; folder: string; remaining: number; answer: (choice: Clash, all: boolean) => void };
