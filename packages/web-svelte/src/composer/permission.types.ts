// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type PermissionAnswer = {
  decision: "allow" | "allow_always" | "deny";
  ruleIndex?: number;
  message?: string;
  updatedInput?: Record<string, unknown>;
};
