// Replaces useDocked (docked-sessions-react.ts).
import { loadDocked, subscribeDocked } from "@web/docked-sessions.ts";
import { external } from "../external.svelte.ts";

export const docked = () => external(subscribeDocked, loadDocked);
