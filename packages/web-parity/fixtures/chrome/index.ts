// Every shot of the chrome spec area; `scenes` is what the harness registers (fixture contract).
import type { Scene } from "../../harness/scene.ts";
import { appShots } from "./app.ts";
import type { Shot } from "./base.ts";
import { dialogShots } from "./dialogs.ts";
import { focusShots } from "./focus.ts";
import { guideShots, themeShots } from "./guide.ts";
import { settingsShots } from "./settings.ts";
import { sidebarShots } from "./sidebar.ts";
import { tabsShots } from "./tabs.ts";

export const chromeShots: Shot[] = [...appShots, ...sidebarShots, ...tabsShots, ...focusShots, ...settingsShots, ...dialogShots, ...guideShots, ...themeShots];
export const scenes: Record<string, Scene> = Object.fromEntries(chromeShots.map((s) => [s.name, s.scene]));
