// Addons slice: the addon list, the host side of the addon bridge, command frames, themes and CSS, the preview route (App.tsx 390-400, 481-488, 1619, 3430-3481).
import type { AddonsListResult } from "@claude-ui/protocol";
import { EMPTY_ADDONS, enabledAddons, logAllowed, type AddonApi, type AddonCommandRun, type AddonsState } from "@web/addons.ts";
import { loadDraft, saveDraft } from "@web/drafts.ts";
import { isPreviewHash } from "@web/addon-preview-route.ts";
import { addonThemes } from "@web/themes.ts";
import { applyAddonCss, applyAddonThemes } from "@web/theme.ts";
import { announceDraft } from "@web/use-draft.ts";
import { addonLog as addonLogRune } from "@/lib/runes/addons.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import type { AddonHandle } from "@/markdown";
import type { AddonsSlice, App } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createAddons(app: App): AddonsSlice {
  let addons = $state.raw<AddonsState>(EMPTY_ADDONS);
  let addonsRev = $state.raw(0);
  /** The first list answer arrived (or failed): addon pane tabs of an unknown addon close only then. */
  let addonsReady = $state.raw(false);
  let addonStatus = $state.raw<Record<string, Record<string, string>>>({});
  /** The addon preview page (`#/addon-preview`) replaces the workspace while the hash is its own. */
  let previewHash = $state.raw(isPreviewHash(location.hash));
  // The addon log (GH-520): own rune, not in AddonsContext, so a log line does not re-render the addon frames and renderers.
  const addonLog = addonLogRune();
  const logSeen = new Map<string, { sec: number; n: number }>();
  const refusedShown = new Set<string>();
  const commandFrames = new Map<string, AddonHandle>();

  $effect(() => {
    const on = () => (previewHash = isPreviewHash(location.hash));
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => (window.removeEventListener("hashchange", on), window.removeEventListener("popstate", on));
  });

  // The host side of the addon bridge (AddonFrame gates every call first).
  const addonApi: AddonApi = {
    // Never sends: the owner session's prompt box when it shows, else its saved draft.
    insert: (sid, text) => {
      if (app.ws.shown?.id === sid && !app.ws.paneRef) return void (app.send.insert = text);
      saveDraft(sid, loadDraft(sid) + text);
      announceDraft(sid);
    },
    status: (sid, addon, text) => {
      const { [addon]: _, ...rest } = addonStatus[sid] ?? {};
      addonStatus = { ...addonStatus, [sid]: text === null || text === "" ? rest : { ...rest, [addon]: text } };
    },
    toast: (addon, text) => app.ui.setToast(`${addon}: ${text}`),
    refused: (addon, type, message) => {
      console.warn(`[addon ${addon}] refused ${type}: ${message}`);
      if (logAllowed(logSeen, addon, Date.now())) addonLog.change({ add: addon, entry: { at: Date.now(), level: "warn", text: `refused ${type}: ${message}` } });
      if (!refusedShown.has(addon)) (refusedShown.add(addon), app.ui.setToast(t("addons.refused", { name: addon, type })));
    },
    log: (addon, level, text) => void (logAllowed(logSeen, addon, Date.now()) && addonLog.change({ add: addon, entry: { at: Date.now(), level, text } })),
  };

  // Command handlers (`/addon:cmd`): one hidden frame per enabled addon with commands, for the shown session (a new frame, so a fresh `init`, on a session switch).
  const commandSession = $derived(app.ws.shown && !app.send.draftShown && !app.ws.paneRef ? app.ws.shown.id : undefined);
  function runAddonCommand(sid: string, c: AddonCommandRun) {
    const h = commandFrames.get(`${c.addon}:${sid}`);
    if (h) h.post({ type: "command.run", name: c.name, args: c.args });
    else app.ui.setToast(t("addons.commandNotReady", { name: c.addon }));
  }

  watch(
    () => [app.conn.status === "connected", addonsRev],
    () => {
      if (app.conn.status !== "connected") return;
      let stale = false;
      // A daemon without addons (a Side-only setup) answers addons_unavailable: no addons, no message.
      app.conn.request<AddonsListResult>({ type: "addons.list" }).then(
        (r) => {
          if (stale) return;
          addons = { addons: r.addons ?? [], picks: r.picks ?? {} };
          addonLog.change({ keep: (r.addons ?? []).map((a) => a.name) });
          addonsReady = true;
        },
        () => {
          if (stale) return;
          addons = EMPTY_ADDONS;
          addonsReady = true;
        },
      );
      return () => void (stale = true);
    },
  );
  // Themes and CSS of the enabled addons (GH-516): the rules and links exist exactly while the addon is enabled.
  watch(
    () => addons.addons,
    () => {
      const on = enabledAddons(addons.addons);
      applyAddonThemes(addonThemes(on));
      applyAddonCss(on);
      // A disabled or removed addon's status entries go.
      const names = new Set(on.map((a) => a.name));
      const s = addonStatus;
      if (Object.values(s).every((m) => Object.keys(m).every((n) => names.has(n)))) return;
      addonStatus = Object.fromEntries(Object.entries(s).map(([sid, m]) => [sid, Object.fromEntries(Object.entries(m).filter(([n]) => names.has(n)))]));
    },
  );

  return {
    get addons() {
      return addons;
    },
    get addonsReady() {
      return addonsReady;
    },
    get addonsRev() {
      return addonsRev;
    },
    set addonsRev(v) {
      addonsRev = v;
    },
    get addonStatus() {
      return addonStatus;
    },
    addonLog,
    addonApi,
    runAddonCommand,
    get commandSession() {
      return commandSession;
    },
    registerCommandFrame(key, h) {
      if (h) commandFrames.set(key, h as AddonHandle);
      else commandFrames.delete(key);
    },
    get previewHash() {
      return previewHash;
    },
    set previewHash(v) {
      previewHash = v;
    },
    leavePreview() {
      history.replaceState(null, "", location.pathname + location.search);
      previewHash = false;
    },
  };
}
