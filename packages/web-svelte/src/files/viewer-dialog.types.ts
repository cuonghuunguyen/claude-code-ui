// Copied from the React source (the types live in a .tsx; never import a .tsx).
import type { connect } from "@web/client.ts";
import type { ViewerTarget } from "@web/viewer.ts";

/** What this dialog shows: a file opens in the file dialog (file-dialog.svelte). */
export type PopupTarget = Exclude<ViewerTarget, { kind: "file" }>;
export type Client = ReturnType<typeof connect>;
