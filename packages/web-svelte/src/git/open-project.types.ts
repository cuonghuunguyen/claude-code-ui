// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type ProjectMode = "open" | "new" | "clone";
export type CloneProgress = { line: string; phase?: string; percent?: number };
