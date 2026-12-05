// Copied from the React source (the types live in a .tsx; never import a .tsx). `icon` is a snippet (React: ReactNode).
import type { Snippet } from "svelte";

export type SelectionAction = { id: string; label: string; icon: Snippet; title?: string; disabled?: boolean; onSelect: () => void };
