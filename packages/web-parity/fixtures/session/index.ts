// Every state of the session spec area, by scene name (= the PNG name stem).
import type { State } from "./types.ts";
import { states as composer } from "./composer.ts";
import { states as newSession } from "./new-session.ts";
import { states as panes } from "./panes.ts";
import { states as requests } from "./requests.ts";
import { states as tools } from "./tools.ts";
import { states as transcript } from "./transcript.ts";

export const SESSION_STATES: Record<string, State> = { ...newSession, ...transcript, ...tools, ...composer, ...requests, ...panes };
