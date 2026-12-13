// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type Held = { reason: "usage_limit" | "not_live"; until?: number } | undefined;
