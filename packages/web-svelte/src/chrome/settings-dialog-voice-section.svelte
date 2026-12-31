<script lang="ts">
  import { onMount } from "svelte";
  import type { Request } from "@web/client.ts";
  import { saveVoiceSettings, VOICE_LANGS, voiceSupported, voiceUnavailable, type VoiceSettings } from "@web/voice-settings.ts";
  import type { VoiceInstall, VoiceLang } from "@claude-ui/protocol";
  import { Button } from "@/components/ui/button";
  import Switch from "@/components/app/switch.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { voiceSettings } from "@/lib/runes/voice-settings.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** Dictation, this browser only: the microphone button and its language. Turning it on or changing the language gets the engine ready on the daemon. */
  let { request }: { request: <T>(msg: Request) => Promise<T> } = $props();
  const s = voiceSettings();
  const supported = voiceSupported();
  let engine = $state<{ lang: VoiceLang; error?: string; ready?: boolean }>();
  const install = async () => {
    const lang = s.current.lang;
    engine = { lang };
    const done = await request<VoiceInstall>({ type: "voice.install", lang }).then(() => ({ lang, ready: true }), (e: Error) => ({ lang, error: e.message }));
    if (engine?.lang === lang) engine = done;
  };
  // Opened again: a download that still runs or failed shows again.
  onMount(() => void (supported && s.current.on && install()));
  const change = (patch: Partial<VoiceSettings>) => {
    saveVoiceSettings(patch);
    if (s.current.on) void install();
    else engine = undefined;
  };
</script>

<Section id="voice" title={t("settings.voice.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.voice.on")}</span>
      <span id="settings-voice-hint" class="block text-muted-foreground text-xs">{supported ? t("settings.voice.hint") : voiceUnavailable()}</span>
    </div>
    <Switch on={s.current.on} label={t("settings.voice.on")} held={!supported} onToggle={(on) => change({ on })} title={t("settings.voice.on")} describedBy="settings-voice-hint" testId="settings-voice-on" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-voice-lang-label" class="block text-sm">{t("settings.voice.lang")}</span>
      <span id="settings-voice-lang-hint" class="block text-muted-foreground text-xs">{t("settings.voice.langHint")}</span>
    </div>
    <Select value={s.current.lang} items={VOICE_LANGS} disabled={!supported || !s.current.on} onValueChange={(v) => v && v !== s.current.lang && change({ lang: v as VoiceLang })}>
      <SelectTrigger aria-labelledby="settings-voice-lang-label" aria-describedby="settings-voice-lang-hint" data-testid="settings-voice-lang" class="w-44 max-md:data-[size=default]:h-11">
        <SelectValue>{#snippet children(v)}{VOICE_LANGS.find((l) => l.value === v)?.label ?? v}{/snippet}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {#each VOICE_LANGS as l (l.value)}
          <SelectItem value={l.value} label={l.label} data-testid="settings-voice-lang-{l.value}">{l.label}</SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
  <div role="status" class="flex items-center gap-3 text-xs empty:hidden" data-testid="settings-voice-status">
    {#if engine?.error}
      <span class="min-w-0 flex-1 text-destructive">{t("settings.voice.failed", { message: engine.error })}</span>
      <Button variant="outline" size="sm" class="max-md:h-11" data-testid="settings-voice-retry" onclick={() => void install()}>{t("settings.voice.retry")}</Button>
    {:else if engine}
      <span class="text-muted-foreground">{t(engine.ready ? "settings.voice.ready" : "settings.voice.downloading")}</span>
    {/if}
  </div>
</Section>
