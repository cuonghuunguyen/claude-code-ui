// Copied from the React source (the types live in a .tsx; never import a .tsx).
export type FindQuery = { query: string; regex: boolean; globs: string; includeIgnored?: boolean };
export type FindReplace = { query: string; regex: boolean; replace: string; dryRun: boolean; files: { path: string; lines: number[]; mtime?: number; size?: number }[] };
