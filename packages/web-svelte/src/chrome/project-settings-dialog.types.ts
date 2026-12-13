// Types of the Project settings dialog's rows (copied from project-settings-dialog.tsx).
import type { ProjectOverrides } from "@claude-ui/protocol";

export type Option = { value: string; label: string };
export type Change = { [K in keyof ProjectOverrides]?: ProjectOverrides[K] | undefined };
/** `save` resolves true when the daemon took the change. */
export type Ui = { readonly busy: boolean; readonly error?: { id: string; message: string }; save: (id: string, change: Change) => Promise<boolean> };
export type Ids = { labelId: string; describedBy: string };
