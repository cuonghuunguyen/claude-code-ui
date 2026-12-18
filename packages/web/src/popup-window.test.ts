// @module-tag user-visible
// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { GONE_KEY, asideTitle, defaultSize, parsePendingPopup, pendingAsideUrl, droppedOutside, isMainWindow, parsePopupDrag, popupDragData, claimMainWindow, livePopups, loadGeometry, markGone, parseGone, parsePopupUrl, popupIdentity, popupKind, popupUrl, registerPopup, saveGeometry, unregisterPopup, windowFeatures, windowName } from "./popup-window.ts";
import { artifactRef, fileRef, parseRef, refOf, standaloneOwner } from "./pane-ref.ts";

afterEach(() => localStorage.clear());
const ID = "0f9c1a52-3b7d-4e0a-9a41-6d2c8b5e7f10";
const loc = (url: string) => {
  const u = new URL(url, "http://x");
  return { pathname: u.pathname, search: u.search };
};

it("the popup URL round-trips a session, a pane, a file path with colons and spaces, an addon pane and an Aside", () => {
  for (const [target, from] of [
    [ID, "main"],
    [`plan:${ID}`, "side"],
    [`changes:${ID}`, "side"],
    [`terminal:${ID}`, "bottom"],
    [fileRef(ID, "C:\\my dir\\a b.ts"), "main"],
    [fileRef(standaloneOwner("host b"), "/srv/a:b.ts"), "main"],
    [artifactRef(ID, "part:1"), "main"],
    [`addon:example:stats:${ID}`, "side"],
    [ID, "aside"],
  ] as const) {
    expect(parsePopupUrl(loc(popupUrl(target, from)))).toEqual({ target, from, identity: target });
  }
  const aside = { owner: ID, from: "part:9", title: "why? & how" };
  expect(parsePopupUrl(loc(popupUrl(ID, "aside", { aside })))).toEqual({ target: ID, from: "aside", identity: ID, aside });
  expect(parsePopupUrl(loc(popupUrl(`terminal:${ID}`, "bottom", { identity: "terminal@/a b" })))).toEqual({ target: `terminal:${ID}`, from: "bottom", identity: "terminal@/a b" });
  expect(parseRef(`changes:${ID}`)).toEqual({ kind: "changes", owner: ID });
  expect(refOf({ kind: "changes", owner: ID })).toBe(`changes:${ID}`);
});

it("a junk popup URL is the normal app", () => {
  expect(parsePopupUrl(loc("/"))).toBeUndefined();
  expect(parsePopupUrl(loc("/popup"))).toBeUndefined();
  expect(parsePopupUrl(loc("/popup?t=nope"))).toBeUndefined();
  expect(parsePopupUrl(loc("/other?t=" + ID))).toBeUndefined();
  expect(parsePopupUrl(loc(`/popup?t=${ID}&from=weird`))).toEqual({ target: ID, from: "main", identity: ID });
});

it("window features clamp to the screen and centre by default; a stored geometry and a drop point win", () => {
  const screen = { availWidth: 1440, availHeight: 860 };
  expect(windowFeatures(undefined, screen)).toBe("popup,width=900,height=700,left=270,top=80");
  // GH-1265: a session window opens wide enough for the docks.
  expect(windowFeatures(undefined, screen, undefined, defaultSize("session"))).toBe("popup,width=1280,height=800,left=80,top=30");
  expect(windowFeatures(undefined, screen, undefined, defaultSize("plan"))).toBe("popup,width=900,height=700,left=270,top=80");
  expect(windowFeatures({ x: 10, y: 20, w: 5000, h: 5000 }, screen)).toBe("popup,width=1440,height=860,left=0,top=0");
  expect(windowFeatures({ x: 100, y: 100, w: 600, h: 400 }, screen)).toBe("popup,width=600,height=400,left=100,top=100");
  expect(windowFeatures({ x: 100, y: 100, w: 600, h: 400 }, screen, { x: 2000, y: -50 })).toBe("popup,width=600,height=400,left=840,top=0");
});

it("geometry is stored per kind; bad JSON reads as none", () => {
  saveGeometry("terminal", { x: 1, y: 2, w: 640, h: 480 });
  saveGeometry("session", { x: 3, y: 4, w: 800, h: 600 });
  expect(loadGeometry()).toEqual({ terminal: { x: 1, y: 2, w: 640, h: 480 }, session: { x: 3, y: 4, w: 800, h: 600 } });
  localStorage.setItem("claude-ui.popupGeometry", "{nope");
  expect(loadGeometry()).toEqual({});
  localStorage.setItem("claude-ui.popupGeometry", JSON.stringify({ a: { x: 1, y: 2, w: "x", h: 3 }, b: { x: 1, y: 2, w: 3, h: 4 } }));
  expect(loadGeometry()).toEqual({ b: { x: 1, y: 2, w: 3, h: 4 } });
});

it("the registry forgets a popup that stopped heart-beating for 15 s", () => {
  registerPopup("a", { target: ID, from: "main", owner: ID }, 1000);
  registerPopup("b", { target: `plan:${ID}`, from: "side", owner: ID }, 9000);
  expect(Object.keys(livePopups(10_000))).toEqual(["a", "b"]);
  expect(Object.keys(livePopups(16_001))).toEqual(["b"]);
  unregisterPopup("b", 16_001);
  expect(livePopups(16_001)).toEqual({});
  expect(localStorage.getItem("claude-ui.popups")).toBeNull();
});

it("kind, identity and window name: one pane of one folder is one window", () => {
  const cwd = (o: string) => (o === ID ? "/p" : undefined);
  expect(popupKind(ID)).toBe("session");
  expect(popupKind(ID, "aside")).toBe("aside");
  expect(popupKind(`terminal:${ID}`)).toBe("terminal");
  expect(popupKind(`addon:example:stats:${ID}`)).toBe("addon:example:stats");
  expect(popupIdentity(`terminal:${ID}`, cwd)).toBe("terminal@/p");
  expect(windowName("terminal@/p")).toBe("claude-ui-popup:terminal@/p");
});

it("the gone marker and the main-window claim read back; junk reads as none", () => {
  markGone({ identity: ID, target: ID, at: 5 });
  expect(parseGone(localStorage.getItem(GONE_KEY))).toEqual({ identity: ID, target: ID, at: 5 });
  expect(parseGone("{")).toBeUndefined();
  expect(isMainWindow("p1")).toBe(true);
  claimMainWindow("p2");
  expect(isMainWindow("p1")).toBe(false);
  expect(isMainWindow("p2")).toBe(true);
});

it("drag-out: a drag that ended on no target outside the window opens a popup; inside, or onto a target, does not", () => {
  const win = { innerWidth: 1000, innerHeight: 700 };
  const end = (dropEffect: string, clientX: number, clientY: number) => ({ dataTransfer: { dropEffect }, clientX, clientY });
  expect(droppedOutside(end("none", 1200, 100), win)).toBe(true);
  expect(droppedOutside(end("none", 500, -5), win)).toBe(true);
  expect(droppedOutside(end("none", 500, 300), win)).toBe(false);
  expect(droppedOutside(end("move", 1200, 100), win)).toBe(false);
  expect(droppedOutside({ dataTransfer: null, clientX: 2000, clientY: 0 }, win)).toBe(false);
});

it("drag back: the popup header's payload reads back; junk does not", () => {
  const aside = { owner: ID, from: "m1", title: "q" };
  expect(parsePopupDrag(popupDragData({ target: ID, from: "aside", aside }))).toEqual({ target: ID, from: "aside", aside });
  expect(parsePopupDrag(popupDragData({ target: `plan:${ID}`, from: "side" }))).toEqual({ target: `plan:${ID}`, from: "side" });
  expect(parsePopupDrag("nope")).toBeUndefined();
  expect(parsePopupDrag(JSON.stringify({ target: "x", from: "main" }))).toBeUndefined();
  expect(parsePopupDrag(undefined)).toBeUndefined();
});

it("the pending Aside page URL round-trips its title and is not a popup target", () => {
  expect(parsePendingPopup(loc(pendingAsideUrl("why? & how")))).toEqual({ title: "why? & how" });
  expect(parsePopupUrl(loc(pendingAsideUrl("x")))).toBeUndefined();
  expect(parsePendingPopup(loc(`/popup?t=${ID}`))).toBeUndefined();
  expect(parsePendingPopup(loc("/?pending=aside"))).toBeUndefined();
  expect(asideTitle("  first line \nsecond")).toBe("first line");
  expect(asideTitle("x".repeat(100))).toHaveLength(80);
});
