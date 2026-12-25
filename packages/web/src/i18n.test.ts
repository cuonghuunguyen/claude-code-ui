// @module-tag user-visible
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocale, browserLocale, getLocale, LOCALES, setLocalePref, translate, type Catalog, type Key } from "./i18n.ts";

// Every catalog on disk, loaded: LOCALES holds only the English texts until a language is picked.
const en = LOCALES.en.messages;
const catalogs = Object.entries(import.meta.glob<{ default: Catalog }>("./i18n/*/index.ts", { eager: true })).map(([path, mod]) => [path.split("/")[2], mod.default] as const);
const placeholders = (m: unknown) => [...new Set(JSON.stringify(m).match(/\{\w+\}/g) ?? [])].sort();

describe("catalogs", () => {
  it("every catalog folder is offered under a name", () => expect(Object.keys(LOCALES).sort()).toEqual(catalogs.map(([c]) => c).sort()));
  for (const [code, cat] of catalogs.filter(([c]) => c !== "en")) {
    it(`${code} has every English key and no other`, () => {
      expect(Object.keys(cat.messages).filter((k) => !(k in en))).toEqual([]);
      expect(Object.keys(en).filter((k) => !(k in cat.messages))).toEqual([]);
    });
    it(`${code} keeps every placeholder of the English text`, () => {
      const wrong = (Object.keys(en) as Key[]).filter((k) => k in cat.messages && placeholders(cat.messages[k]).join() !== placeholders(en[k]).join());
      expect(wrong).toEqual([]);
    });
    it(`${code} plurals have an "other" form`, () => {
      const bad = Object.entries(cat.messages).filter(([, m]) => typeof m === "object" && !m.other);
      expect(bad).toEqual([]);
    });
  }
});

describe("translate", () => {
  it("falls back to English for a key the locale lacks, never the raw key", () => {
    LOCALES.zz = { name: "Test", messages: {} };
    expect(translate("zz", "language.label")).toBe(en["language.label"]);
    expect(translate("nope", "language.label")).toBe(en["language.label"]);
    delete LOCALES.zz;
  });

  it("picks the plural form by count and fills placeholders", () => {
    LOCALES.ru = { name: "Test", messages: { ["language.label" as Key]: { one: "{count} файл", few: "{count} файла", many: "{count} файлов", other: "{count} файла" } } };
    LOCALES.ko = { name: "Test", messages: { ["language.label" as Key]: { other: "{count} tệp ở {path}" } } };
    expect(translate("ru", "language.label", { count: 1 })).toBe("1 файл");
    expect(translate("ru", "language.label", { count: 3 })).toBe("3 файла");
    expect(translate("ru", "language.label", { count: 5 })).toBe("5 файлов");
    expect(translate("ko", "language.label", { count: 1, path: "src" })).toBe("1 tệp ở src");
    delete LOCALES.ru;
    delete LOCALES.ko;
  });

  it("leaves an unknown placeholder as written", () => {
    LOCALES.zz = { name: "Test", messages: { ["language.label" as Key]: "{a} {b}" } };
    expect(translate("zz", "language.label", { a: 1 })).toBe("1 {b}");
    delete LOCALES.zz;
  });
});

describe("language choice", () => {
  it("follows the browser by primary subtag, else English", () => {
    expect(browserLocale(["vi-VN", "en"])).toBe("vi");
    expect(browserLocale(["fr-FR", "de"])).toBe("en");
    expect(browserLocale(["fr-FR", "vi"])).toBe("vi");
  });

  it("a pick applies at once, sets <html lang> and is kept", async () => {
    await setLocalePref("vi");
    expect(getLocale()).toBe("vi");
    expect(document.documentElement.lang).toBe("vi");
    expect(localStorage.getItem("claude-ui.locale")).toBe("vi");
    setLocalePref("system");
    expect(getLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});

describe("prototype keys are no locale", () => {
  it("translate and resolveLocale ignore a locale name like Object.prototype members", () => {
    expect(translate("constructor", "language.label")).toBe(en["language.label"]);
    expect(translate("__proto__", "language.label")).toBe(en["language.label"]);
    expect(resolveLocale("constructor")).toBe(browserLocale());
  });
});

describe("a catalog that is not loaded yet", () => {
  const fresh = () => (vi.resetModules(), import("./i18n.ts"));
  afterEach(() => (vi.doUnmock("./i18n/vi/index.ts"), localStorage.clear()));

  it("a stored language is in use, with its texts, once localeReady resolves", async () => {
    localStorage.setItem("claude-ui.locale", "vi");
    const m = await fresh();
    await m.localeReady;
    expect([m.getLocale(), m.t("language.label"), document.documentElement.lang]).toEqual(["vi", "Ngôn ngữ", "vi"]);
  });

  it("the old language stays complete until the new texts are here; the last pick wins", async () => {
    const m = await fresh();
    const seen: string[] = [];
    m.subscribe(() => seen.push(`${m.getLocale()}:${m.t("language.label")}`));
    const first = m.setLocalePref("vi");
    expect([m.getLocalePref(), m.getLocale()]).toEqual(["vi", "en"]);
    await m.setLocalePref("en");
    await first;
    expect(m.getLocale()).toBe("en");
    await m.setLocalePref("vi");
    expect(new Set(seen)).toEqual(new Set(["en:Language", "vi:Ngôn ngữ"]));
  });

  it("a catalog that cannot be fetched leaves the app in the old language", async () => {
    vi.doMock("./i18n/vi/index.ts", () => { throw new Error("404"); });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const m = await fresh();
    await m.setLocalePref("vi");
    expect([m.getLocale(), m.getLocalePref(), document.documentElement.lang, m.t("language.label")]).toEqual(["en", "vi", "en", "Language"]);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
