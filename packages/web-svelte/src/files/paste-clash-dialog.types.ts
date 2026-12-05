// Copied from the React source (the types live in a .tsx; never import a .tsx).
import type { Clash } from "@web/transfer.ts";

export type ClashAsk = { name: string; folder: string; remaining: number; answer: (choice: Clash, all: boolean) => void };
