<script lang="ts">
  import { CODEX_MIN, LOCAL_SIDE, type CodexAccountResult, type ListResult, type Settings, type SettingsPatch, type SideInfo } from "@claude-ui/protocol";
  import { untrack } from "svelte";
  import type { Request } from "@web/client.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { isImeKey } from "@web/ime.ts";
  import { sideTitle } from "@web/side-info.ts";
  import Switch from "@/components/app/switch.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import CodexMachine from "./codex-machine.svelte";

  type Props = {
    codex: Settings["codex"];
    /** The daemon's environment turns Codex on: the switch does nothing. */
    forced: boolean;
    /** The last push about the login, per machine (Side id). */
    accounts?: Record<string, CodexAccountResult>;
    sides?: SideInfo[];
    sideEngines?: NonNullable<ListResult["sideEngines"]>;
    /** The daemon passes a request on to the Codex of a Side. */
    sidesKnown?: boolean;
    /** The machine of the shown project. */
    side?: string;
    saving: boolean;
    /** `quiet`: a refusal throws and is not shown in the dialog banner (the caller shows it). */
    save: (patch: SettingsPatch, field?: string, rethrow?: boolean, quiet?: boolean) => Promise<void>;
    request: <T>(m: Request) => Promise<T>;
  };
  let { codex, forced, accounts = {}, sides = [], sideEngines = {}, sidesKnown = false, side = LOCAL_SIDE, saving, save, request }: Props = $props();

  let draft = $state<string>();
  // The daemon alone judges the path: its refusal shows under the field.
  let invalid = $state<string>();
  const on = $derived(forced || codex.enabled);

  // Each machine has its own program and login. A daemon that runs `codex.*` for itself only (`sidesKnown` off) has no list.
  const names = labels();
  const ready = $derived(sidesKnown ? sides.filter((s) => s.id !== LOCAL_SIDE && s.state === "ready") : []);
  const offers = (s: SideInfo) => !!sideEngines[s.id]?.some((e) => e.engine === "codex");
  const here = $derived(sides.find((s) => s.id === LOCAL_SIDE) ?? { id: LOCAL_SIDE, label: t("settings.sides.local") });
  /** Two machines can have the same name of the user: then their own labels tell them apart. */
  const title = (s: Pick<SideInfo, "id" | "label">) => {
    const name = sideTitle(s as SideInfo, names.current.sides);
    return name !== s.label && [here, ...sides].some((o) => o.id !== s.id && sideTitle(o as SideInfo, names.current.sides) === name) ? `${name} (${s.label})` : name;
  };
  const open = $derived([...(on ? [here] : []), ...ready.filter(offers)].map((s) => ({ value: s.id, label: title(s) })));
  const without = $derived(on ? ready.filter((s) => sideEngines[s.id] && !offers(s)).map(title) : []);
  // The machine of the shown project first; later only the user moves it. A Side that drops stays: what the user types next is meant for it, not for the machine that would take its place.
  let picked = $state(untrack(() => (open.some((p) => p.value === side) ? side : (open[0]?.value ?? LOCAL_SIDE))));
  let pickedLabel = untrack(() => open.find((p) => p.value === picked)?.label);
  const gone = $derived.by(() => {
    if (picked === LOCAL_SIDE || open.some((p) => p.value === picked)) return undefined;
    const s = sides.find((x) => x.id === picked);
    // Connected and without Codex now: `without` says so, or Codex is off everywhere.
    const connected = s?.state === "ready";
    if (connected && sideEngines[picked] && !open.length) return undefined;
    return { value: picked, label: s ? title(s) : (pickedLabel ?? picked), connected };
  });
  const places = $derived(gone ? [...open, gone] : open);
  const place = $derived(places.find((p) => p.value === picked) ?? places[0]);
  $effect(() => {
    if (!place) return;
    picked = place.value;
    pickedLabel = place.label;
  });
  // Why the switch did not move.
  let refused = $state<string>();
  const toggle = (enabled: boolean) => {
    refused = undefined;
    save({ codex: { enabled } }, undefined, true, true).catch((e: Error) => (refused = e.message));
  };

  const commit = () => {
    if (draft === undefined) return;
    const v = draft.trim();
    invalid = undefined;
    if (v === codex.path) return (draft = undefined);
    save({ codex: { path: v } }, undefined, true, true).then(
      () => (draft = undefined),
      (e: Error) => (invalid = e.message),
    );
  };
  const NAME = ENGINE_NAME.codex;
</script>

<section aria-labelledby="settings-codex" class="flex flex-col" data-testid="settings-codex">
  <h3 id="settings-codex" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("settings.codex.title")}</h3>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.codex.enabled.label")}</span>
      <span id="settings-codex-enabled-hint" class="block text-muted-foreground text-xs">{t("settings.codex.enabled.hint", { min: CODEX_MIN })}</span>
      {#if forced}<span class="block text-muted-foreground text-xs" data-testid="settings-codex-forced">{t("settings.codex.forced")}</span>{/if}
      {#if refused}<span role="alert" class="block text-destructive text-xs" data-testid="settings-codex-refused">{refused}</span>{/if}
    </div>
    <Switch {on} label={t("settings.codex.enabled.label")} held={saving || forced} onToggle={toggle} title={t("settings.codex.enabled.label")} describedBy="settings-codex-enabled-hint" testId="settings-codex-enabled" />
  </div>
  {#if on}
    <p class="border-t py-2 text-muted-foreground text-xs" data-testid="settings-codex-notes">{t("settings.codex.notes")}</p>
  {/if}
  {#if place}
    {#if places.length > 1 || place.value !== LOCAL_SIDE}
      <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div class="min-w-0 flex-1">
          <span id="settings-codex-where-label" class="block text-sm">{t("settings.codex.where.label")}</span>
          <span id="settings-codex-where-hint" class="block text-muted-foreground text-xs">{t("settings.codex.where.hint")}</span>
        </div>
        <Select value={place.value} items={places} onValueChange={(v) => v && (picked = v)}>
          <SelectTrigger aria-labelledby="settings-codex-where-label" aria-describedby="settings-codex-where-hint" data-testid="settings-codex-where" class="w-44 max-md:data-[size=default]:h-11">
            <SelectValue>{#snippet children(v)}<span class="truncate">{places.find((p) => p.value === v)?.label ?? v}</span>{/snippet}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {#each places as p (p.value)}
              <SelectItem value={p.value} label={p.label} data-testid="settings-codex-where-{p.value}">{p.label}</SelectItem>
            {/each}
          </SelectContent>
        </Select>
      </div>
    {/if}
    {#if without.length}
      <p class="border-t py-2 text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="settings-codex-without">{t("settings.codex.where.without", { names: without.join(", ") })}</p>
    {/if}
    {#if place.value === LOCAL_SIDE}
      <label class="flex flex-col gap-1 border-t py-2">
        <span class="text-sm">{t("settings.engine.path.label", { engine: NAME })}</span>
        <input
          value={draft ?? codex.path}
          oninput={(e) => ((draft = e.currentTarget.value), (invalid = undefined))}
          onblur={commit}
          onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
          disabled={saving}
          aria-invalid={!!invalid}
          aria-describedby="settings-codex-path-hint settings-codex-path-error"
          class="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
          data-testid="settings-codex-path"
        />
        <span id="settings-codex-path-hint" class="text-muted-foreground text-xs">{t("settings.engine.path.hint", { binary: "codex" })}</span>
        {#if invalid}
          <span id="settings-codex-path-error" role="alert" class="text-destructive text-xs" data-testid="settings-codex-path-error">{invalid}</span>
        {/if}
      </label>
    {/if}
    {#if gone && !gone.connected}
      <p class="border-t py-2 text-sm [overflow-wrap:anywhere]" role="status" data-testid="settings-codex-away">{t("settings.codex.where.away", { name: gone.label })}</p>
    {/if}
    {#key place.value}
      <!-- Hidden, not removed, while the Side is away: the code of a sign-in that waits there is nowhere else. -->
      <div hidden={!!gone}>
        <CodexMachine side={place.value} name={place.label} path={place.value === LOCAL_SIDE ? codex.path : ""} account={accounts[place.value]} away={!!gone} {request} />
      </div>
    {/key}
  {/if}
</section>
