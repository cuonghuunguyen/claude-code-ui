// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { Card, Described } from "@web/notify.ts";

export type CardItem = { card: Card; d: Described; title: string; place: string; cwd?: string };
