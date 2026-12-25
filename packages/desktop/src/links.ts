// What a URL is for the windows, and what a `claude-ui://` link stands for (docs/spec.md "Desktop app").
import { isAbsolute } from "node:path";

/**
 * `daemon`: the web app. `blank`: a window the page fills later (OAuth sign-in opens a blank tab, then sets its location). `inline`: content the page
 * made itself. `external`: the default browser. `deny`: anything else (`file:`, custom schemes).
 */
export type Target = "daemon" | "blank" | "inline" | "external" | "deny";

/** `origin`: `http://127.0.0.1:<port>` once the main window is connected. */
export function classify(raw: string, origin: string | undefined): Target {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "deny";
  }
  if (url.protocol === "about:") return url.pathname === "blank" ? "blank" : url.pathname === "srcdoc" ? "inline" : "deny";
  if (url.protocol === "data:" || url.protocol === "blob:") return "inline";
  if (url.protocol === "http:" || url.protocol === "https:") return origin !== undefined && url.origin === origin ? "daemon" : "external";
  return url.protocol === "mailto:" ? "external" : "deny";
}

/**
 * The web app's fragment for `claude-ui://session/<id>` or `claude-ui://open?path=<absolute path>` (the same ones as `claude-ui open`); undefined for
 * any other form. `isDir`: true a folder, false a file, undefined it does not exist.
 */
export function fragmentFor(link: string, isDir: (path: string) => boolean | undefined): string | undefined {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return undefined;
  }
  if (url.protocol !== "claude-ui:") return undefined;
  if (url.host === "session") return /^\/[\w-]{1,100}$/.test(url.pathname) ? `#${url.pathname.slice(1)}` : undefined;
  if (url.host !== "open") return undefined;
  const path = url.searchParams.get("path");
  if (!path || !isAbsolute(path)) return undefined;
  const dir = isDir(path);
  return dir === undefined ? undefined : `#${dir ? "open-folder" : "open-file"}=${encodeURIComponent(path)}`;
}
