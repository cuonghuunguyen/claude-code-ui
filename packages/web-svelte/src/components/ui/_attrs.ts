// Shared helpers that map bits-ui state attributes to the Base UI ones, so React class strings (`data-open:`, `data-closed:`, `data-popup-open:`, `data-checked:` ...) work unchanged.
// bits-ui already emits data-starting-style / data-ending-style (Presence), data-highlighted, data-disabled, data-side, data-align, data-selected.
import type { Snippet } from "svelte";

// biome-ignore lint/suspicious/noExplicitAny: bits-ui child-snippet props are an open attribute bag.
export type Attrs = Record<string, any>;
/** The `render` replacement: `{#snippet child({ props })}<a {...props}>..</a>{/snippet}`. */
export type ChildSnippet<S extends object = object> = Snippet<[{ props: Attrs } & S]>;

export const openAttrs = (open: boolean): Attrs => ({
  "data-open": open ? "" : undefined,
  "data-closed": open ? undefined : "",
});

export type AttrMode =
  /** popup / panel / backdrop / root: data-open | data-closed */
  | "popup"
  /** popup trigger: data-popup-open while open */
  | "trigger"
  /** collapsible trigger: data-panel-open while open */
  | "panel-trigger"
  /** checkbox / radio / switch-like items: data-checked | data-unchecked */
  | "check";

/** Convert the bits-ui `data-state` of `props` to Base UI attributes. `data-state` itself is removed (Base UI does not emit it). */
export function baseAttrs(props: Attrs, mode: AttrMode = "popup"): Attrs {
  const { "data-state": state, ...rest } = props;
  const on = state === "open" || state === "delayed-open" || state === "instant-open" || state === "checked";
  switch (mode) {
    case "trigger":
      return { ...rest, "data-popup-open": on ? "" : undefined };
    case "panel-trigger":
      return { ...rest, "data-panel-open": on ? "" : undefined };
    case "check":
      return { ...rest, "data-checked": on ? "" : undefined, "data-unchecked": on || state === undefined ? undefined : "" };
    default:
      return { ...rest, ...openAttrs(on) };
  }
}

/** The side / align Base UI puts on both Positioner and Popup. */
export const placement = (props: Attrs): Attrs => ({ "data-side": props["data-side"], "data-align": props["data-align"] });

/** Base UI `finalFocus` / `initialFocus`: element | true (default) | false (do not move focus) | null/undefined (default). */
export type FocusTarget = (() => HTMLElement | boolean | null | undefined) | HTMLElement | boolean | null;
export function focusHandler(target?: FocusTarget): ((e: Event) => void) | undefined {
  if (target === undefined) return undefined;
  return (e: Event) => {
    const v = typeof target === "function" ? target() : target;
    if (v === true || v == null) return;
    e.preventDefault();
    if (v !== false) v.focus();
  };
}

const VARS =
  "--transform-origin:var(--bits-floating-transform-origin);--available-height:var(--bits-floating-available-height);--available-width:var(--bits-floating-available-width);--anchor-width:var(--bits-floating-anchor-width);--anchor-height:var(--bits-floating-anchor-height)";

/** Props for the Base UI "Positioner" element (bits-ui wrapper div): class, data-side/align and the Base UI CSS variables (`--transform-origin`, `--available-height`, `--anchor-width` ...). */
export function positionerAttrs(wrapperProps: Attrs, popupProps: Attrs, className?: string): Attrs {
  // bits-ui copies the popup's computed z-index into the wrapper's inline style (`auto` when the popup sets none); Base UI lets the Positioner class decide.
  const style = typeof wrapperProps.style === "string" ? wrapperProps.style.replace(/(^|;)\s*z-index\s*:[^;]*/g, "$1") : "";
  return { ...wrapperProps, ...placement(popupProps), ...(className ? { class: className } : {}), style: `${style};${VARS}` };
}

/** Removes the transform / transform-origin declarations bits-ui puts in an arrow's inline style (the React class strings own the transform). */
export const stripTransform = (style: unknown): string | undefined =>
  typeof style === "string" ? style.replace(/(^|;)\s*transform(-origin)?\s*:[^;]*/g, "$1") : undefined;
