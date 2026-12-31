// Dictation (Settings > General, off by default): the microphone button of the prompt box and the language it listens for. Per browser: the microphone and the engine are this device's.
import type { VoiceLang } from "@claude-ui/protocol";
import { IS_DESKTOP } from "./desktop.ts";
import { t } from "./i18n.ts";

export type VoiceSettings = { on: boolean; lang: VoiceLang };
/** Each language in its own name, like the app language list. */
export const VOICE_LANGS: { value: VoiceLang; label: string }[] = [
  { value: "vi", label: "Tiếng Việt" },
  { value: "en", label: "English" },
];

const KEY = "claude-ui.voice";
const parse = (v: string | null): VoiceSettings => ({ on: !!v?.startsWith("on:"), lang: v?.endsWith("en") ? "en" : "vi" });
// Storage blocked: the choice lasts while the page is open.
let memory: string | null = null;
let raw: string | null | undefined;
let value = parse(null);
/** The same object until the stored value changes. */
export const loadVoiceSettings = (): VoiceSettings => {
  let v = memory;
  try {
    v = localStorage.getItem(KEY);
  } catch {
    // See `memory`.
  }
  if (v !== raw) (raw = v), (value = parse(v));
  return value;
};

const listeners = new Set<() => void>();
export function saveVoiceSettings(patch: Partial<VoiceSettings>) {
  const s = { ...loadVoiceSettings(), ...patch };
  memory = `${s.on ? "on" : "off"}:${s.lang}`;
  try {
    localStorage.setItem(KEY, memory);
  } catch {
    // See `memory`.
  }
  listeners.forEach((l) => l());
}

export function subscribeVoiceSettings(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => (e.key === KEY || e.key === null) && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** The microphone needs https or localhost; the desktop app does not grant it. */
export const voiceSupported = () => !IS_DESKTOP && typeof AudioWorkletNode !== "undefined" && !!globalThis.navigator?.mediaDevices?.getUserMedia;
export const voiceUnavailable = () => t(IS_DESKTOP ? "settings.voice.unavailableDesktop" : globalThis.isSecureContext ? "settings.voice.unavailableBrowser" : "settings.voice.unavailable");
