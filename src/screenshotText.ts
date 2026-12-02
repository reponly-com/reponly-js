/**
 * The text work behind page screenshots (screenshot.ts): CSS values, XML names and
 * font matching. No DOM, so it's tested in Node. Dependency-free.
 */

/** Put it on anything a screenshot must not show (private details, your own chat UI). */
export const SCREENSHOT_IGNORE_ATTRIBUTE = "data-reponly-ignore";

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** "screenshot-2026-12-02-090507.png", in the visitor's local time. */
export function screenshotFileName(date: Date, extension: "png" | "jpg"): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `screenshot-${day}-${time}.${extension}`;
}

const XML_NAME = /^[A-Za-z_][\w.-]*$/;
const XML_PREFIXED = /^(?:xlink|xml|xmlns):[A-Za-z_][\w.-]*$/;

/**
 * HTML takes attribute names like `@click` or `x-on:click` (Vue, Alpine) that make the copy
 * invalid XML, and then the whole picture fails to draw. Only these names are kept.
 */
export const isXmlSafeAttribute = (name: string): boolean =>
  XML_NAME.test(name) || XML_PREFIXED.test(name);

const XML_FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Text without what XML 1.0 forbids: control characters and broken emoji halves. */
export const xmlSafeText = (text: string): string => text.replace(XML_FORBIDDEN, "");

const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/g;

/** Every `url(...)` in a CSS value, without its quotes. */
export function cssUrls(value: string): string[] {
  return [...value.matchAll(CSS_URL)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
}

/** Each `url(...)` swapped for its copy (a data: URL), or for `none` when there's no copy. */
export function replaceCssUrls(value: string, copyOf: (url: string) => string | null): string {
  return value.replace(CSS_URL, (_match, double?: string, single?: string, bare?: string) => {
    const copy = copyOf(double ?? single ?? bare ?? "");
    return copy ? `url("${copy}")` : "none";
  });
}

/** A CSS value split on top-level spaces, so `calc(50% + 2px)` stays one part. */
function cssParts(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value.trim()) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (/\s/.test(char) && depth === 0) {
      if (current) parts.push(current);
      current = "";
    } else current += char;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * The `translate` that shows a scrolled container's child where it is on screen: the copy is
 * never scrolled, so each child moves up and left by the scroll, on top of its own translate.
 */
export function shiftedTranslate(current: string, scrollLeft: number, scrollTop: number): string {
  if (!current || current === "none") return `${-scrollLeft}px ${-scrollTop}px`;
  const [x = "0px", y = "0px", z] = cssParts(current);
  return `calc(${x} - ${scrollLeft}px) calc(${y} - ${scrollTop}px)${z ? ` ${z}` : ""}`;
}

/** Colours that let what's behind show through: no fill needed. */
export const isTransparentColor = (color: string): boolean =>
  !color || color === "transparent" || /^rgba\(.*,\s*0\)$/.test(color);

/** An @font-face rule, or a font the page loaded (document.fonts), as CSS spells them. */
export type FontFaceKey = { family: string; style: string; weight: string; unicodeRange: string };

const WEIGHT_KEYWORDS: Record<string, string> = { normal: "400", bold: "700" };

const family = (face: FontFaceKey) => face.family.replace(/["']/g, "").trim().toLowerCase();
const variant = (face: FontFaceKey) => {
  const weight = face.weight.trim().toLowerCase() || "normal";
  return `${family(face)}|${face.style.trim().toLowerCase() || "normal"}|${WEIGHT_KEYWORDS[weight] ?? weight}`;
};
/** "U+0000-00FF, U+0131" and "U+0-FF,U+131" are the same range; none means every character. */
const range = (face: FontFaceKey) =>
  face.unicodeRange.toUpperCase().replace(/\s+/g, "").replace(/([+-])0+(?=[0-9A-F])/g, "$1") ||
  "U+0-10FFFF";

/**
 * Which @font-face rules to copy into a screenshot (their indexes): the ones the page loaded,
 * matched on family, style, weight and character range. A loaded font whose range matches no
 * rule (browsers spell ranges differently) takes every rule of its family, style and weight.
 */
export function pickFontFaces(rules: FontFaceKey[], loaded: FontFaceKey[]): Set<number> {
  const picked = new Set<number>();
  for (const face of loaded) {
    const sameVariant = rules.flatMap((rule, index) => (variant(rule) === variant(face) ? [index] : []));
    const exact = sameVariant.filter((index) => range(rules[index]) === range(face));
    for (const index of exact.length > 0 ? exact : sameVariant) picked.add(index);
  }
  return new Set([...picked].sort((a, b) => a - b));
}
