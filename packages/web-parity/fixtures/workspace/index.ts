// The workspace states in order, for specs/workspace.spec.ts. (Scenes are registered by each file's `scenes` export, not here.)
import type { WsState } from "./base.ts";
import { STATES as files } from "./files.ts";
import { STATES as filetab } from "./filetab.ts";
import { STATES as find } from "./find.ts";
import { STATES as viewer } from "./viewer.ts";
import { STATES as terminal } from "./terminal.ts";
import { STATES as changes } from "./changes.ts";
import { STATES as graph } from "./graph.ts";
import { STATES as projects } from "./projects.ts";

export const STATES: WsState[] = [...files, ...filetab, ...find, ...viewer, ...terminal, ...changes, ...graph, ...projects];
