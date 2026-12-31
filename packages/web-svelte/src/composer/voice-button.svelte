<script lang="ts">
  // Dictation: the language switch and the microphone button of the prompt toolbar. Click records, click again hands over the text.
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import MicIcon from "@lucide/svelte/icons/mic";
  import SquareIcon from "@lucide/svelte/icons/square";
  import { GHOST } from "@web/toolbar-logic.ts";
  import { addToDraft } from "@web/use-draft.ts";
  import { saveVoiceSettings, VOICE_LANGS, voiceSupported } from "@web/voice-settings.ts";
  import { startRecording, type InstallVoice, type Recording } from "@web/voice.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { voiceSettings } from "@/lib/runes/voice-settings.svelte";

  let { install, draftKey, onText, onError }: { install: InstallVoice; /** Gets the text when the box is gone before it is ready. */ draftKey?: string; onText: (text: string) => void; onError: (message: string | undefined) => void } = $props();

  /** A forgotten recording ends by itself. */
  const MAX_MS = 10 * 60_000;
  const s = voiceSettings();
  const lang = $derived(s.current.lang);
  const langLabel = $derived(t("app.voice.language", { language: VOICE_LANGS.find((l) => l.value === lang)!.label }));
  let phase = $state<"idle" | "starting" | "recording" | "working">("idle");
  const label = $derived(phase === "recording" ? t("app.voice.stop") : phase === "idle" ? t("app.voice.start") : t("app.voice.working"));
  let recording: Recording | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  let key: string | undefined; // The props cannot be read after the unmount.
  $effect(() => {
    key = draftKey;
  });
  // A permission request or a question replaces the box while the user speaks: the speech so far goes to the draft.
  $effect(() => () => {
    gone = true;
    if (recording) stop(recording).catch(failed);
  });

  const failed = (e: Error) => {
    phase = "idle";
    if (!gone) onError(e.name === "NotAllowedError" ? t("app.voice.denied") : t("app.voice.failed", { message: e.message }));
  };
  const start = async () => {
    onError(undefined);
    phase = "starting";
    const r = await startRecording(lang, install);
    if (gone) return r.cancel();
    recording = r;
    phase = "recording";
    limit = setTimeout(click, MAX_MS);
    r.ready.catch((e: Error) => {
      if (recording !== r) return; // Stopped already: `stop` reports it.
      recording = undefined;
      clearTimeout(limit);
      r.cancel();
      failed(e);
    });
  };
  const stop = async (r: Recording) => {
    recording = undefined;
    clearTimeout(limit);
    phase = "working";
    const text = await r.stop();
    phase = "idle";
    if (gone) return void (text && key && addToDraft(key, text));
    if (text) onText(text);
    else onError(t("app.voice.nothing"));
  };
  const click = () => {
    if (phase === "idle") start().catch(failed);
    else if (recording) stop(recording).catch(failed);
  };
</script>

<!-- Turned off elsewhere while it records: the button stays until the text is in. -->
{#if voiceSupported() && (s.current.on || phase !== "idle")}
  <button
    type="button"
    aria-label={langLabel}
    title={langLabel}
    data-testid="voice-lang"
    disabled={phase !== "idle"}
    class="{GHOST} flex w-7 shrink-0 items-center justify-center px-0! text-xs disabled:opacity-50 pointer-coarse:w-11"
    onclick={() => saveVoiceSettings({ lang: lang === "vi" ? "en" : "vi" })}
  >
    {lang.toUpperCase()}
  </button>
  <button
    type="button"
    aria-label={label}
    title={label}
    data-testid="voice"
    data-phase={phase}
    aria-disabled={phase === "starting" || phase === "working"}
    class="{GHOST} flex w-7 shrink-0 items-center justify-center px-0! pointer-coarse:w-11 {phase === 'recording' ? 'text-destructive!' : ''}"
    onclick={click}
  >
    {#if phase === "recording"}<SquareIcon class="size-4 animate-pulse fill-current motion-reduce:animate-none" />
    {:else if phase === "idle"}<MicIcon class="size-4" />
    {:else}<LoaderIcon class="size-4 animate-spin motion-reduce:animate-none" />{/if}
  </button>
{/if}
