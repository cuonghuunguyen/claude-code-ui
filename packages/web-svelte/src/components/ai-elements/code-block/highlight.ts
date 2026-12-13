// Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md.
import type { BundledLanguage, BundledTheme, HighlighterGeneric, ThemedToken } from "shiki";

export type { BundledLanguage, ThemedToken };

export interface TokenizedCode {
  tokens: ThemedToken[][];
  fg: string;
  bg: string;
}

// Highlighter cache (singleton per language)
const highlighterCache = new Map<string, Promise<HighlighterGeneric<BundledLanguage, BundledTheme>>>();
// Token cache
const tokensCache = new Map<string, TokenizedCode>();
// Subscribers for async token updates
const subscribers = new Map<string, Set<(result: TokenizedCode) => void>>();

const getTokensCacheKey = (code: string, language: BundledLanguage) => {
  const start = code.slice(0, 100);
  const end = code.length > 100 ? code.slice(-100) : "";
  return `${language}:${code.length}:${start}:${end}`;
};

const getHighlighter = (language: BundledLanguage): Promise<HighlighterGeneric<BundledLanguage, BundledTheme>> => {
  const cached = highlighterCache.get(language);
  if (cached) return cached;
  // shiki loads on the first block drawn, not with the entry chunk.
  const promise = import("shiki").then(({ createHighlighter }) => createHighlighter({ langs: [language], themes: ["github-light", "github-dark"] }));
  highlighterCache.set(language, promise);
  return promise;
};

/** Raw tokens for immediate display while highlighting loads. */
export const createRawTokens = (code: string): TokenizedCode => ({
  bg: "transparent",
  fg: "inherit",
  tokens: code.split("\n").map((line) => (line === "" ? [] : [{ color: "inherit", content: line } as ThemedToken])),
});

/** Synchronous cache lookup; on a miss it starts highlighting and calls `callback` with the result. */
export const highlightCode = (code: string, language: BundledLanguage, callback?: (result: TokenizedCode) => void): TokenizedCode | null => {
  const key = getTokensCacheKey(code, language);
  const cached = tokensCache.get(key);
  if (cached) return cached;

  if (callback) {
    if (!subscribers.has(key)) subscribers.set(key, new Set());
    subscribers.get(key)?.add(callback);
  }

  getHighlighter(language)
    .then((highlighter) => {
      const langToUse = highlighter.getLoadedLanguages().includes(language) ? language : "text";
      const result = highlighter.codeToTokens(code, { lang: langToUse, themes: { dark: "github-dark", light: "github-light" } });
      const tokenized: TokenizedCode = { bg: result.bg ?? "transparent", fg: result.fg ?? "inherit", tokens: result.tokens };
      tokensCache.set(key, tokenized);
      const subs = subscribers.get(key);
      if (subs) {
        for (const sub of subs) sub(tokenized);
        subscribers.delete(key);
      }
    })
    .catch((error) => {
      console.error("Failed to highlight code:", error);
      subscribers.delete(key);
    });

  return null;
};

// Shiki uses bitflags for font styles: 1=italic, 2=bold, 4=underline
/** Inline style of one token (colors, font style, and the dual-theme CSS variables in `htmlStyle`). */
export const tokenStyle = (token: ThemedToken): string => {
  const fs = token.fontStyle ?? 0;
  const parts: string[] = [];
  if (token.bgColor) parts.push(`background-color:${token.bgColor}`);
  if (token.color) parts.push(`color:${token.color}`);
  if (fs & 1) parts.push("font-style:italic");
  if (fs & 2) parts.push("font-weight:bold");
  if (fs & 4) parts.push("text-decoration:underline");
  for (const [k, v] of Object.entries(token.htmlStyle ?? {})) parts.push(`${k}:${v}`);
  return parts.join(";");
};
