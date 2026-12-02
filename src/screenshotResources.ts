/**
 * What a page screenshot (screenshot.ts) has to carry inside it: a picture drawn
 * from SVG loads nothing from the network, so the page's stylesheets, the fonts it uses and its
 * visible images go in as text and data: URLs. Dependency-free.
 */
import { cssUrls, pickFontFaces, type FontFaceKey } from "./screenshotText.js";

const FETCH_TIMEOUT_MS = 8_000;
/** A larger file is left out (shown empty) rather than slowing the screenshot down. */
const MAX_RESOURCE_BYTES = 8 * 1024 * 1024;
/** All copies together: past this the rest are left out, so a phone's tab never runs out of memory. */
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

/** A file's copy as a data: URL, or null when the browser won't hand it over. Cached per URL. */
export type Inliner = (url: string) => Promise<string | null>;

export function createInliner(): Inliner {
  const copies = new Map<string, Promise<string | null>>();
  let budget = MAX_TOTAL_BYTES;
  const withinBudget = (copy: string | null) => {
    if (!copy || copy.length > budget) return null;
    budget -= copy.length;
    return copy;
  };
  return (url) => {
    const known = copies.get(url);
    if (known) return known;
    const copy = url.startsWith("data:")
      ? Promise.resolve(url)
      : fetchResource(url, readDataUrl).then(withinBudget);
    copies.set(url, copy);
    return copy;
  };
}

async function fetchResource<T>(
  url: string,
  read: (response: Response) => Promise<T | null>,
): Promise<T | null> {
  if (!/^(?:https?|blob):/i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // The page already loaded these: the cached copy is the one on screen.
    const response = await fetch(url, {
      mode: "cors",
      cache: "force-cache",
      signal: controller.signal,
    });
    return response.ok ? await read(response) : null;
  } catch {
    // Another site's file without CORS, offline or too slow: that spot stays empty.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readDataUrl(response: Response): Promise<string | null> {
  const blob = await response.blob();
  if (blob.size > MAX_RESOURCE_BYTES) return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function resolveUrl(url: string, base: string): string | null {
  try {
    return new URL(url, base).href;
  } catch {
    return null;
  }
}

/** The page's stylesheets as one text, in order, with the fonts it shows inlined. */
export async function pageCss(inline: Inliner): Promise<string> {
  const loaded = loadedFonts();
  const sheets = [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets ?? [])];
  const parts = await Promise.all(sheets.map((sheet) => sheetCss(sheet, loaded, inline)));
  return parts.join("\n");
}

/** Fonts load only when text uses them, so loaded ones are the ones worth copying. */
function loadedFonts(): FontFaceKey[] {
  const faces: FontFaceKey[] = [];
  document.fonts?.forEach((face) => {
    if (face.status !== "loaded") return;
    const { family, style, weight, unicodeRange } = face;
    faces.push({ family, style, weight, unicodeRange });
  });
  return faces;
}

const withMedia = (css: string, media: string | undefined) =>
  media && media !== "all" ? `@media ${media}{${css}}` : css;

async function sheetCss(
  sheet: CSSStyleSheet,
  loaded: FontFaceKey[],
  inline: Inliner,
): Promise<string> {
  if (sheet.disabled) return "";
  const rules = readRules(sheet) ?? (sheet.href ? await fetchRules(sheet.href) : null);
  if (!rules) return "";
  const css = await rulesCss(rules, sheet.href ?? document.baseURI, loaded, inline);
  return withMedia(css, sheet.media?.mediaText);
}

function readRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules;
  } catch {
    // Another origin's stylesheet, loaded without CORS: read it again below.
    return null;
  }
}

/** Another origin's stylesheet, fetched over CORS (font services allow it) and parsed here. */
async function fetchRules(href: string): Promise<CSSRuleList | null> {
  const text = await fetchResource(href, (response) => response.text());
  if (text === null) return null;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    return sheet.cssRules;
  } catch {
    // A browser without constructable stylesheets: this sheet is left out.
    return null;
  }
}

const fontKey = (rule: CSSFontFaceRule): FontFaceKey => ({
  family: rule.style.getPropertyValue("font-family"),
  style: rule.style.getPropertyValue("font-style"),
  weight: rule.style.getPropertyValue("font-weight"),
  unicodeRange: rule.style.getPropertyValue("unicode-range"),
});

async function rulesCss(
  rules: CSSRuleList,
  base: string,
  loaded: FontFaceKey[],
  inline: Inliner,
): Promise<string> {
  const list = Array.from(rules);
  const fonts = list.filter((rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule);
  const picked = pickFontFaces(fonts.map(fontKey), loaded);
  const keep = new Set(fonts.filter((_rule, index) => picked.has(index)));
  const parts = await Promise.all(
    list.map((rule) => {
      if (rule instanceof CSSFontFaceRule)
        return keep.has(rule) ? fontFaceCss(rule, base, inline) : "";
      if (rule instanceof CSSImportRule) return importCss(rule, base, loaded, inline);
      return rule.cssText;
    }),
  );
  return parts.join("\n");
}

async function importCss(
  rule: CSSImportRule,
  base: string,
  loaded: FontFaceKey[],
  inline: Inliner,
): Promise<string> {
  const href = resolveUrl(rule.href, base);
  if (!href) return "";
  const rules = (rule.styleSheet && readRules(rule.styleSheet)) ?? (await fetchRules(href));
  return rules ? withMedia(await rulesCss(rules, href, loaded, inline), rule.media?.mediaText) : "";
}

/** The rule with its first source (the one browsers pick: woff2 is listed first) inlined. */
async function fontFaceCss(rule: CSSFontFaceRule, base: string, inline: Inliner): Promise<string> {
  const [first] = cssUrls(rule.style.getPropertyValue("src"));
  if (!first) return rule.cssText; // local() fonts need nothing.
  const href = resolveUrl(first, base);
  const copy = href ? await inline(href) : null;
  if (!copy) return "";
  const declarations = Array.from(rule.style)
    .filter((name) => name !== "src")
    .map((name) => `${name}:${rule.style.getPropertyValue(name)}`);
  return `@font-face{${[...declarations, `src:url("${copy}")`].join(";")}}`;
}
