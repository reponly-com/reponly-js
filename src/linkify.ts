/**
 * Finds links in plain message text so a chat UI can make them clickable. Pure and
 * framework-free. Only http(s) and mailto hrefs come out, so a message can never produce a
 * javascript: or data: link.
 */

export type TextSegment =
  { type: "text"; text: string } | { type: "link"; text: string; href: string };

/**
 * Email parts are capped at the lengths addresses allow (64-character local part, 63-character
 * labels, a few of them): unbounded runs made a long word without "@" take quadratic time, and
 * this also runs on the server (previews, emails). No lookbehind: the widget supports older Safari.
 */
const LINK_PATTERN =
  /\b(?:https?:\/\/|www\.)[^\s<>]+|[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}\b/gi;

/** Characters that end a sentence more often than they end a URL. */
const TRAILING_PUNCTUATION = /[.,:;!?'"*_~]$/;

const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

/** Drops trailing punctuation and closing brackets that have no opener inside the link. */
function trimLink(candidate: string): string {
  let link = candidate;
  for (;;) {
    const last = link[link.length - 1] ?? "";
    const opener = CLOSERS[last];
    if (TRAILING_PUNCTUATION.test(last)) link = link.slice(0, -1);
    else if (opener && count(link, last) > count(link, opener)) link = link.slice(0, -1);
    else return link;
  }
}

function hrefFor(text: string): string | null {
  if (text.includes("@") && !/^https?:\/\/|^www\./i.test(text)) return `mailto:${text}`;
  const withScheme = /^www\./i.test(text) ? `https://${text}` : text;
  try {
    const url = new URL(withScheme);
    const webUrl = url.protocol === "http:" || url.protocol === "https:";
    return webUrl && /[a-z0-9]/i.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function pushText(segments: TextSegment[], text: string): void {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last?.type === "text")
    segments[segments.length - 1] = { type: "text", text: last.text + text };
  else segments.push({ type: "text", text });
}

/** Splits text into plain and link segments; joining every segment's text gives the input back. */
export function linkify(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const link = trimLink(match[0]);
    const href = link ? hrefFor(link) : null;
    if (!href) continue;
    pushText(segments, text.slice(cursor, match.index));
    segments.push({ type: "link", text: link, href });
    cursor = match.index + link.length;
  }
  pushText(segments, text.slice(cursor));
  return segments;
}
