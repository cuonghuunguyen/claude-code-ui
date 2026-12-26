// Only the dialog's lazy chunk imports this: kept out of `workspaces.ts`, which is in the entry chunk.
import type { Workspace } from "@claude-ui/protocol";

export function saveCheck(list: Workspace[], draft: { id?: string; name: string }): "name" | "duplicate" | undefined {
  const name = draft.name.trim().toLowerCase();
  if (!name) return "name";
  return list.some((w) => w.id !== draft.id && w.name.trim().toLowerCase() === name) ? "duplicate" : undefined;
}
