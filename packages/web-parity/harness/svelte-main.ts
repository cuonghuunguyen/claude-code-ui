// Svelte entry: same flow as react-main.tsx, mounting packages/web-svelte App.svelte.
import { mount } from "svelte";
import App from "../../web-svelte/src/shell/app-root.svelte";
import "../../web-svelte/src/index.css";
import { fakeEmitted, useFakeDaemon } from "../../web/src/fake-client.ts";
import { GUIDE_KEY, takeFirstUseSnapshot } from "../../web/src/guide.ts";
import { applyTheme } from "../../web/src/theme.ts";
import { daemonFor } from "./scene.ts";
import { SCENES } from "./scenes.ts";

const params = new URLSearchParams(location.search);
const name = params.get("scene") ?? "";
const scene = SCENES[name];
if (!scene) throw new Error(`unknown scene "${name}"; known: ${Object.keys(SCENES).join(", ")}`);

localStorage.clear();
const storage = { [GUIDE_KEY]: JSON.stringify({ v: 1, origin: "existing", basics: "done", session: "done" }), ...scene.storage };
for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
takeFirstUseSnapshot();
applyTheme(params.get("theme") === "dark" ? "dark" : "light")();
if (location.hash !== scene.hash) location.hash = scene.hash;
useFakeDaemon(daemonFor(scene));

mount(App, { target: document.getElementById("root")! });

// A stub App never connects, so fakeEmitted would never settle: wait at most 3 s for it (the real App emits at once).
void Promise.race([fakeEmitted, new Promise((r) => setTimeout(r, 3000))])
  .then(() => document.fonts.ready)
  .then(() => new Promise((r) => setTimeout(r, 500)))
  .then(() => void (document.body.dataset.sceneReady = "1"));
