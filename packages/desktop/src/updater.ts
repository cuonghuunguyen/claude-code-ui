// App updates (docs/desktop-release.md): reads the manifest, asks, downloads, checks the signature, stops the daemon this app started, replaces the app.
import { app, net } from "electron";
import { mark } from "./log.ts";
import { released, relaunchApp, runInstaller, swapApp, swapAppImage } from "./install.ts";
import { canUpdate, checkUpdate, offerIn, platformKey, type Offer } from "./update-feed.ts";
import { message } from "./windows.ts";

/** Set by the build (scripts/build.mjs). */
declare const UPDATE_KEY: string;
declare const UPDATE_URL: string;
declare const SMOKE: boolean;

export type UpdateHost = { node: string; stopDaemon: () => Promise<void> };
let busy = false;

const tell = (text: string) => message({ type: "info", title: "Claude UI updates", message: text });
async function get(url: string) {
  const r = await net.fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

/** `asked`: from the tray item, which always gets an answer; the check at start is silent unless there is an update. */
export async function checkForUpdate(host: UpdateHost, asked: boolean) {
  if (busy) return;
  busy = true;
  try {
    if (!canUpdate(process.platform, app.isPackaged, process.env.APPIMAGE)) {
      if (asked) await tell("This installation is updated by your package manager, or it is a development build.");
      return;
    }
    let offer: Offer | undefined;
    try {
      offer = offerIn(await (await get(UPDATE_URL)).json(), app.getVersion(), platformKey(process.platform, process.arch));
    } catch (e) {
      mark(`update check failed: ${(e as Error).message}`);
      if (asked) await tell("Claude UI could not check for updates. Check your internet connection and try again later.");
      return;
    }
    if (offer) await install(host, offer);
    else if (asked) await tell("Claude UI is up to date.");
  } finally {
    busy = false;
  }
}

async function install(host: UpdateHost, offer: Offer) {
  const answer = SMOKE ? 0 : await message({
    type: "question",
    title: "Claude UI update",
    message: `Claude UI ${offer.version} is available (you have ${app.getVersion()}).`,
    detail: `${offer.notes ? `${offer.notes.slice(0, 600)}\n\n` : ""}Install it now? Claude UI restarts afterwards; the daemon it started is stopped first.`,
    buttons: ["Install and restart", "Later"],
    defaultId: 0,
    cancelId: 1,
  });
  if (answer !== 0) return;
  let data: Buffer;
  try {
    data = Buffer.from(await (await get(offer.url)).arrayBuffer());
    checkUpdate(data, offer, UPDATE_KEY);
  } catch (e) {
    mark(`update download failed: ${(e as Error).message}`);
    await tell(`The update could not be downloaded: ${(e as Error).message}`);
    return;
  }
  mark(`update ${offer.version} downloaded`);
  await host.stopDaemon();
  try {
    if (process.platform === "darwin") {
      const bundle = /^(.*?\.app)\/Contents\//.exec(process.execPath)![1]!;
      await swapApp(bundle, data, offer.version);
      relaunchApp(bundle);
    } else if (process.platform === "win32") {
      if (!(await released(host.node, 15_000))) throw new Error("a program of Claude UI is still running");
      runInstaller(data, offer.version);
    } else swapAppImage(process.env.APPIMAGE!, data);
    mark(`update ${offer.version} installed`);
  } catch (e) {
    mark(`update install failed: ${(e as Error).message}`);
    await tell(`The update could not be installed: ${(e as Error).message}\n\nClaude UI restarts with the version you have.`);
    app.relaunch();
  }
  app.exit(0);
}
