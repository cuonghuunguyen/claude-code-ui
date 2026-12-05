<script lang="ts" module>
  import type { EffectColors, EffectPulse, EffectState, EventMessage } from "@claude-ui/addon-sdk";
  import { effectDpr, watchedAttrs, type EffectSpec } from "@web/addon-effects.ts";
  import type { Box } from "./addon-effects.types.ts";

  const ids = new WeakMap<Element, number>();
  let nextId = 0;
  const idOf = (el: Element) => ids.get(el) ?? (ids.set(el, ++nextId), nextId);
  const nextKey = () => ++nextId;

  const post = (frame: HTMLIFrameElement | undefined, msg: EventMessage) => frame?.contentWindow?.postMessage({ v: 1, ...msg }, "*");

  function readState(el: Element, spec: EffectSpec): EffectState {
    const win = spec.effect.target === "window";
    const attrs = Object.fromEntries(watchedAttrs(spec.effect).map((a) => [a, el.getAttribute(a)]));
    return { "focus-within": win ? document.hasFocus() : el.matches(":focus-within"), hover: el.matches(":hover"), attrs };
  }

  function boxOf(el: Element, win: boolean): Box {
    if (win) return { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  const offScreen = (b: Box) => b.w <= 0 || b.h <= 0 || b.y + b.h < 0 || b.x + b.w < 0 || b.y > innerHeight || b.x > innerWidth;

  /** Resolved colours of the current theme (a probe element turns `var(--x)` and color-mix into a colour the canvas takes). */
  function themeColors(): EffectColors {
    const probe = document.createElement("span");
    probe.style.display = "none";
    document.body.append(probe);
    const get = (v: string) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color);
    const c = { primary: get("--primary"), ink: get("--muted-foreground"), bg: get("--background"), fg: get("--foreground"), card: get("--card") };
    probe.remove();
    return c;
  }

  const frameStyle = (b: Box, bleed: number) => ({ left: b.x - bleed, top: b.y - bleed, width: b.w + 2 * bleed, height: b.h + 2 * bleed });
  /** Per frame, outside the render: what was last sent and the watchdog reports. */
  type Info = { box: Box; bleed: number; state: string; paused: boolean; loaded: boolean; pulses: Set<EffectPulse>; reports: { at: number; ms: number }[]; fadeTimer?: ReturnType<typeof setTimeout> };
</script>

<script lang="ts">
  // The effect host (capability `ui.effect`, docs/spec.md "Addon effects", ADR 0006): one sandboxed canvas frame per matching target, placed over it
  // (`above`) or behind the app (`below`, window only), never under the pointer or the keyboard. The frame gets geometry, state flags, public `data-*`
  // attribute values, pulses and theme colours: never text, session data or the token. Pure rules in @web/addon-effects.ts.
  import { capFrames, effectSpecs, FADE_MS, specKey, watchdog, whenMatches } from "@web/addon-effects.ts";
  import { AddonApiContext, AddonsContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { colorTheme, dark as darkRune } from "@/lib/runes/theme.svelte";
  import { frameUrl } from "@/markdown";
  import type { Live } from "./addon-effects.types.ts";

  const addons = AddonsContext.get();
  const api = AddonApiContext.get();
  const dark = darkRune();
  const theme = colorTheme();
  const specs = $derived(effectSpecs(addons.current.addons));
  let live = $state.raw<Live[]>([]);
  // The source of truth for the handlers below (an effect that read `live` would re-run on every change).
  let liveNow: Live[] = [];
  const setLive = (next: Live[] | ((l: Live[]) => Live[])) => {
    liveNow = typeof next === "function" ? next(liveNow) : next;
    live = liveNow;
  };
  const frames = new Map<string, HTMLIFrameElement>();
  const info = new Map<string, Info>();
  /** Effects the watchdog stopped: off until the page reloads. */
  const killed = new Set<string>();
  const toasted = new Set<string>();
  let motion = $state(true);
  let schedule: () => void = () => {};

  // An effect of an addon that is gone or disabled leaves in this render, not a frame later.
  const shown = $derived.by(() => {
    const keys = new Set(specs.map(specKey));
    return live.filter((l) => keys.has(specKey(l.spec)) && !killed.has(specKey(l.spec)));
  });

  $effect(() => {
    const sp = specs;
    if (!sp.length) {
      setLive((l) => (l.length ? [] : l));
      return;
    }
    const html = document.documentElement;
    let raf = 0;
    const drop = (key: string) => {
      clearTimeout(info.get(key)?.fadeTimer);
      info.delete(key);
    };
    const scan = () => {
      raf = 0;
      motion = html.dataset.motion !== "off";
      const prev = liveNow;
      const active = sp.filter((s) => !killed.has(specKey(s)) && (!s.effect.option || html.getAttribute(`data-opt-${s.effect.option}`) === "on"));
      // Fading frames count against the caps first (they are still on screen), then the matching targets in DOM order.
      const cands: { spec: EffectSpec; el: Element; base: string; fading?: Live }[] = prev.filter((l) => l.fading).map((l) => ({ spec: l.spec, el: l.el, base: "", fading: l }));
      for (const spec of active) {
        const els = spec.effect.target === "window" ? [html] : [...document.querySelectorAll(`[data-part=${JSON.stringify(spec.effect.target)}]`)];
        for (const el of els) if (whenMatches(spec.effect.when, readState(el, spec))) cands.push({ spec, el, base: `${specKey(spec)}:${idOf(el)}` });
      }
      const allowed = new Set(capFrames(cands).flatMap((c) => (c.fading ? [] : [c.base])));
      const baseOf = (l: Live) => l.key.slice(0, l.key.lastIndexOf(":"));
      // The frames in place keep their order: moving an iframe in the DOM reloads it. New ones go last.
      const activeKeys = new Set(active.map(specKey));
      const next: Live[] = [];
      for (const l of prev) {
        const there = l.el.isConnected && activeKeys.has(specKey(l.spec));
        if (!there) drop(l.key);
        else if (l.fading || allowed.has(baseOf(l))) next.push(l);
        else {
          // No longer wanted while its target and its effect are still there (only `when` turned false): fade out.
          next.push({ ...l, fading: true });
          const i = info.get(l.key);
          if (i) {
            post(frames.get(l.key), { type: "effect.fade" });
            i.fadeTimer = setTimeout(() => remove(l.key), FADE_MS);
          }
        }
      }
      const placed = new Set(next.filter((l) => !l.fading).map(baseOf));
      for (const c of cands) if (!c.fading && allowed.has(c.base) && !placed.has(c.base)) (placed.add(c.base), next.push({ key: `${c.base}:${nextKey()}`, spec: c.spec, el: c.el, fading: false }));
      // Geometry, state and pause of the frames in place; the new ones get theirs at render and at load.
      for (const l of next) {
        const win = l.spec.effect.target === "window";
        const bleed = win ? 0 : l.spec.effect.bleed;
        const box = boxOf(l.el, win);
        const state = readState(l.el, l.spec);
        const paused = document.hidden || offScreen(box);
        const s = JSON.stringify(state);
        const i = info.get(l.key);
        if (!i) {
          info.set(l.key, { box, bleed, state: s, paused, loaded: false, pulses: new Set(), reports: [] });
          continue;
        }
        const frame = frames.get(l.key);
        if (box.x !== i.box.x || box.y !== i.box.y || box.w !== i.box.w || box.h !== i.box.h) {
          if (frame) Object.assign(frame.style, Object.fromEntries(Object.entries(frameStyle(box, bleed)).map(([k, v]) => [k, `${v}px`])));
          if (i.loaded && (box.w !== i.box.w || box.h !== i.box.h)) post(frame, { type: "effect.rect", rect: { w: box.w, h: box.h }, dpr: effectDpr(box.w + 2 * bleed, box.h + 2 * bleed, devicePixelRatio) });
          i.box = box;
        }
        if (s !== i.state && i.loaded && !l.fading) {
          post(frame, { type: "effect.state", state });
          i.pulses.add("state");
        }
        i.state = s;
        if (paused !== i.paused) {
          if (frame) frame.style.visibility = paused ? "hidden" : "";
          if (i.loaded) post(frame, { type: "effect.pause", paused });
          i.paused = paused;
        }
        if (i.loaded && !l.fading) for (const p of i.pulses) post(frame, { type: "effect.pulse", name: p });
        i.pulses.clear();
      }
      if (next.length !== prev.length || next.some((l, k) => l !== prev[k])) setLive(next);
    };
    const remove = (key: string) => {
      drop(key);
      setLive((l) => l.filter((x) => x.key !== key));
      schedule(); // a frame waiting for the slot of this one
    };
    schedule = () => void (raf ||= requestAnimationFrame(scan));
    const pulse = (name: EffectPulse) => (e: Event) => {
      for (const l of liveNow) if (!l.fading && (l.spec.effect.target === "window" || l.el.contains(e.target as Node))) info.get(l.key)?.pulses.add(name);
      schedule();
    };
    const onInput = pulse("input");
    const onFocus = pulse("focus");
    const onAny = () => schedule();
    const attrs = [...new Set(["data-part", "data-motion", ...sp.flatMap((s) => watchedAttrs(s.effect)), ...sp.flatMap((s) => (s.effect.option ? [`data-opt-${s.effect.option}`] : []))])];
    const mo = new MutationObserver(onAny);
    mo.observe(html, { subtree: true, childList: true, attributes: true, attributeFilter: attrs });
    const ro = new ResizeObserver(onAny);
    ro.observe(html);
    document.addEventListener("input", onInput, true);
    document.addEventListener("focusin", onFocus, true);
    for (const ev of ["focusout", "pointerover", "pointerout", "visibilitychange"]) document.addEventListener(ev, onAny, true);
    addEventListener("scroll", onAny, { capture: true, passive: true });
    addEventListener("resize", onAny);
    addEventListener("blur", onAny);
    addEventListener("focus", onAny);
    scan();
    return () => {
      cancelAnimationFrame(raf);
      schedule = () => {};
      mo.disconnect();
      ro.disconnect();
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("focusin", onFocus, true);
      for (const ev of ["focusout", "pointerover", "pointerout", "visibilitychange"]) document.removeEventListener(ev, onAny, true);
      removeEventListener("scroll", onAny, { capture: true });
      removeEventListener("resize", onAny);
      removeEventListener("blur", onAny);
      removeEventListener("focus", onAny);
    };
  });

  // Effect frames send only effect.ready / effect.done / effect.frameCost. Any bridge request is refused: an effect has no session, prompt or toast.
  $effect(() => {
    const onMessage = (e: MessageEvent) => {
      const key = [...frames].find(([, f]) => f.contentWindow === e.source)?.[0];
      const l = key && liveNow.find((x) => x.key === key);
      if (!key || !l) return;
      const m = e.data as { v?: unknown; id?: unknown; type?: unknown; ms?: unknown };
      if (!m || m.v !== 1 || typeof m.type !== "string") return;
      const frame = frames.get(key);
      if (typeof m.id === "string") {
        const message = `${m.type} is not available in an effect`;
        api.refused(l.spec.addon.name, m.type, message);
        return frame?.contentWindow?.postMessage({ v: 1, id: m.id, ok: false, error: { code: "refused", message } }, "*");
      }
      if (m.type === "effect.ready" && frame) frame.style.opacity = "1";
      else if (m.type === "effect.done" && l.fading) {
        clearTimeout(info.get(key)?.fadeTimer);
        info.delete(key);
        setLive((x) => x.filter((y) => y.key !== key));
        schedule();
      } else if (m.type === "effect.frameCost" && typeof m.ms === "number" && Number.isFinite(m.ms)) {
        const i = info.get(key);
        if (!i) return;
        const now = Date.now();
        const w = watchdog([...i.reports, { at: now, ms: m.ms }], now);
        i.reports = w.kept;
        if (!w.over) return;
        const sk = specKey(l.spec);
        killed.add(sk);
        for (const x of liveNow) if (specKey(x.spec) === sk) (clearTimeout(info.get(x.key)?.fadeTimer), info.delete(x.key));
        setLive((x) => x.filter((y) => specKey(y.spec) !== sk));
        if (!toasted.has(l.spec.addon.name)) (toasted.add(l.spec.addon.name), api.toast(l.spec.addon.name, t("addons.effectSlow", { effect: l.spec.effect.id })));
      }
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  });

  // A window effect behind the app: the panels switch to --panel-alpha while it shows (index.css).
  const below = $derived(shown.some((l) => l.spec.effect.layer === "below"));
  $effect.pre(() => {
    if (!below) return;
    document.documentElement.setAttribute("data-effect-below", "");
    return () => document.documentElement.removeAttribute("data-effect-below");
  });

  $effect(() => () => info.forEach((i) => clearTimeout(i.fadeTimer)));

  const mode = $derived(dark.current ? "dark" : "light");
  const specOf = (l: Live) => specs.find((s) => specKey(s) === specKey(l.spec)) ?? l.spec;

  /** One frame: ref and the geometry style are set once per element (the scan moves and shows it afterwards, like the React host). */
  const attach = (l: Live) => (f: HTMLIFrameElement) => {
    const spec = specOf(l);
    const win = spec.effect.target === "window";
    const bleed = win ? 0 : spec.effect.bleed;
    const i = info.get(l.key);
    const box = i?.box ?? boxOf(l.el, win);
    Object.assign(f.style, Object.fromEntries(Object.entries(frameStyle(box, bleed)).map(([k, v]) => [k, `${v}px`])));
    f.style.visibility = i?.paused ? "hidden" : "";
    frames.set(l.key, f);
    return () => void (frames.get(l.key) === f && frames.delete(l.key));
  };
  const loaded = (l: Live, f: HTMLIFrameElement) => {
    const cur = info.get(l.key);
    if (!cur) return;
    const spec = specOf(l);
    const bleed = spec.effect.target === "window" ? 0 : spec.effect.bleed;
    cur.loaded = true;
    f.style.opacity = "0"; // a reloaded document shows again only once it is ready
    const b = cur.box;
    post(f, { type: "effect.init", rect: { w: b.w, h: b.h }, bleed, dpr: effectDpr(b.w + 2 * bleed, b.h + 2 * bleed, devicePixelRatio), theme: mode, colors: themeColors(), motion });
    post(f, { type: "effect.state", state: JSON.parse(cur.state) as EffectState });
    if (cur.paused) post(f, { type: "effect.pause", paused: true });
    if (l.fading) post(f, { type: "effect.fade" });
  };
</script>

{#snippet layer(where: "above" | "below")}
  {@const list = shown.filter((l) => l.spec.effect.layer === where)}
  {#if list.length}
    <div data-effect-layer={where} aria-hidden="true" style="position: fixed; inset: 0; z-index: {where === 'above' ? 40 : -1}; pointer-events: none; overflow: hidden;">
      <!-- A theme, mode or reduced-motion change gives a fresh frame and a fresh init. -->
      {#each list as l (`${l.key}:${theme.current}:${mode}:${motion}`)}
        {@const spec = specOf(l)}
        <iframe
          {@attach attach(l)}
          src={frameUrl(spec.addon, spec.effect.entry)}
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
          aria-hidden="true"
          tabindex="-1"
          inert
          title=""
          data-testid={`addon-effect-${spec.addon.name}-${spec.effect.id}`}
          data-effect={`${spec.addon.name}:${spec.effect.id}`}
          style="position: absolute; border: 0; background: transparent; color-scheme: {mode}; pointer-events: none; opacity: 0;"
          onload={(e) => loaded(l, e.currentTarget as HTMLIFrameElement)}
        ></iframe>
      {/each}
    </div>
  {/if}
{/snippet}

{@render layer("below")}
{@render layer("above")}
