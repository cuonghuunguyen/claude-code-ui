// Replaces useLanding (flight-react.ts). Attachment for a user message row: `<div {@attach landing(text)}>`; runs on mount.
import { land } from "@web/flight.ts";

export const landing = (text: string) => (node: HTMLElement) => land(node, text);
