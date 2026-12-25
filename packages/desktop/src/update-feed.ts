// The update manifest (`latest.json`) and the choice of what to install; no Electron in here.
import { verified } from "./minisign.ts";

export type Offer = { version: string; notes: string; url: string; signature: string };

const parts = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
/** Whether `a` is a newer release than `b`; anything but `x.y.z` is not. */
export function newer(a: string, b: string) {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}

/** The manifest's platform key, e.g. `darwin-aarch64`. */
export const platformKey = (platform: string, arch: string) => `${platform === "win32" ? "windows" : platform}-${arch === "arm64" ? "aarch64" : "x86_64"}`;

/** The update for this installation, undefined when it is up to date; throws on a manifest without a usable entry. */
export function offerIn(manifest: unknown, current: string, key: string): Offer | undefined {
  const m = manifest as { version?: unknown; notes?: unknown; platforms?: Record<string, { url?: unknown; signature?: unknown }> } | null;
  if (typeof m?.version !== "string") throw new Error("the update manifest has no version");
  if (!newer(m.version, current)) return undefined;
  const entry = m.platforms?.[key];
  if (typeof entry?.url !== "string" || typeof entry.signature !== "string") throw new Error(`the update manifest has no entry for ${key}`);
  return { version: m.version, notes: typeof m.notes === "string" ? m.notes : "", url: entry.url, signature: entry.signature };
}

/** Throws unless `data` is signed and the signature names this version: an older signed build must not pass as an update. */
export function checkUpdate(data: Buffer, offer: Offer, publicKey: string) {
  const version = /(?:^|\t)version:([^\t]+)/.exec(verified(data, offer.signature, publicKey))?.[1];
  if (version !== offer.version) throw new Error(`the update is signed as version ${version ?? "unknown"}, not ${offer.version}`);
}

/** Only the AppImage replaces itself on Linux: a .deb belongs to the package manager. A development build never updates. */
export const canUpdate = (platform: string, packaged: boolean, appImage: string | undefined) => packaged && (platform !== "linux" || !!appImage);
