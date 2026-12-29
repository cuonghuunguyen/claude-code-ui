// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type ModelFooterProps = { error?: string; onRetry: () => void; onConnect?: () => void };
export type SendState = "idle" | "running" | "needs_input" | "disconnected";

/** The chooser trigger's text on a narrow and a wide toolbar (React: a ReactNode of two spans); the classes pick which one shows. */
export type ChooserTrigger = { short: string; shortClass: string; long: string; longClass: string };
/** `group`: consecutive items of one group sit under its label (OpenCode: the provider). */
export type ChooserItem<T extends string = string> = { value: T; label: string; trigger?: ChooserTrigger; description?: string; group?: string };

/** A slash command asks a toolbar control to open; each new `seq` opens it. */
export type PickerRequest = { which: "models" | "variants" | "agents" | "permissions" | "context"; seq: number };
