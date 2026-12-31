import { loadVoiceSettings, subscribeVoiceSettings } from "@web/voice-settings.ts";
import { external } from "../external.svelte.ts";

/** Settings > General > Dictation; follows a save here or in another tab. */
export const voiceSettings = () => external(subscribeVoiceSettings, loadVoiceSettings);
