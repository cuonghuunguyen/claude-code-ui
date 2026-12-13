// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { connect } from "@web/client.ts";

export type Client = ReturnType<typeof connect>;
