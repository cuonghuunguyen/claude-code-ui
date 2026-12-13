// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type PlanAccounts = { accounts: { id: string; name: string }[]; active: string; envToken: boolean; onSwitch: (id: string) => void; onManage?: () => void };
export type PlanProject = { name: string; account: string; globalName: string; onGlobal: () => void; onSettings?: () => void };
