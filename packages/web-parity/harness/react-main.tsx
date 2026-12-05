// React entry: boots the real packages/web App with the scene's storage, theme and hash; the fake daemon answers it.
import { createRoot } from "react-dom/client";
import { App } from "../../web/src/App.tsx";
import { fakeEmitted, useFakeDaemon } from "../../web/src/fake-client.ts";
import { GUIDE_KEY, takeFirstUseSnapshot } from "../../web/src/guide.ts";
import "../../web/src/index.css";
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

createRoot(document.getElementById("root")!).render(<App />);

void fakeEmitted
  .then(() => document.fonts.ready)
  .then(() => new Promise((r) => setTimeout(r, 500)))
  .then(() => void (document.body.dataset.sceneReady = "1"));
