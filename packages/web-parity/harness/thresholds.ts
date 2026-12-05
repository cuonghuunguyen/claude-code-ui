// Every tolerated difference between React and Svelte: one entry, one mandatory reason. Default maxDiffPixelRatio is 0.
// Key = `thresholdKey` of shoot() (default: the PNG name without extension, then the scene name).
export type Threshold = {
  /** Why the Svelte render may differ. Mandatory. */
  reason: string;
  maxDiffPixelRatio?: number;
  /** CSS selectors masked in both builds. */
  mask?: string[];
};

export const DEFAULT_MAX_DIFF_PIXEL_RATIO = 0;

export const THRESHOLDS: Record<string, Threshold> = {};

export function thresholdFor(...keys: string[]): Threshold | undefined {
  for (const k of keys) {
    const t = THRESHOLDS[k];
    if (t) {
      if (!t.reason.trim()) throw new Error(`threshold "${k}" has no reason`);
      return t;
    }
  }
}
