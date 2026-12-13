// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { SessionSearchHits, SessionsSearchResult, SearchHit } from "@claude-ui/protocol";

export type Messages = {
  /** The shown project (absent: all projects only). */
  cwd?: string;
  search: (query: string, cwd: string | undefined, onResult: (r: SessionSearchHits) => void) => Promise<SessionsSearchResult>;
  open: (sessionId: string, hit: SearchHit, query: string) => void;
};
