// Copied from the React source (addon-effects.tsx; never import a .tsx).
import type { EffectSpec } from "@web/addon-effects.ts";

export type Box = { x: number; y: number; w: number; h: number };
export type Live = { key: string; spec: EffectSpec; el: Element; fading: boolean };
