// The Assistant folder as reactive state: components that depend on `isAssistantCwd` read it through this, so they update when the list reply names the folder.
import { getAssistantCwd, subscribeAssistantCwd } from "@web/tabs.ts";
import { external } from "../external.svelte.ts";

export const assistantCwd = () => external(subscribeAssistantCwd, getAssistantCwd);
