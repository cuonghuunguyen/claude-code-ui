// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type ModelFooterProps = { error?: string; onRetry: () => void; onConnect: () => void };
export type SendState = "idle" | "running" | "needs_input" | "disconnected";
