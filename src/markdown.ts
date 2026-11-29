/**
 * The small Markdown subset chat messages support: quotes ("> "), lists, fenced code (```) and
 * `inline code`, plus links. Lists come from typing only (composerTyping.ts): "• " items, and
 * numbered items whose "1." is followed by a no-break space. A pasted "- " or "1. " stays text.
 * Pure and framework-free: it returns a tree, and your UI renders it (as text nodes, never as
 * HTML). Reponly's hosted widget, inbox and emails read messages with this same parser.
 */
import { BULLET, NUMBER_MARK } from "./composerTyping.js";
import { linkify } from "./linkify.js";

export type Inline =
  | { type: "text"; text: string }
  | { type: "link"; text: string; href: string }
  | { type: "code"; text: string };

export type Block =
  | { type: "paragraph"; inlines: Inline[] }
  | { type: "code"; text: string }
  | { type: "quote"; blocks: Block[] }
  | { type: "list"; ordered: boolean; start: number; items: Block[][] };

/** Quotes and lists inside each other; deeper markers stay plain text. */
const MAX_DEPTH = 4;
const FENCE = /^\s*```/;
const QUOTE = /^\s{0,3}> ?(.*)$/;
const BULLET_ITEM = new RegExp(`^(\\s{0,3})${BULLET} +(.*)$`);
const NUMBERED_ITEM = new RegExp(`^(\\s{0,3})(\\d{1,9})\\.${NUMBER_MARK}(.*)$`);
const BLANK = /^\s*$/;

type ListMarker = { ordered: boolean; number: number; indent: number; rest: string };

function listMarker(line: string): ListMarker | null {
  const numbered = NUMBERED_ITEM.exec(line);
  if (numbered) {
    const [, indent, number, rest] = numbered;
    return { ordered: true, number: Number(number), indent: indent.length, rest };
  }
  const bullet = BULLET_ITEM.exec(line);
  if (bullet) return { ordered: false, number: 1, indent: bullet[1].length, rest: bullet[2] };
  return null;
}

/** Text with `code` spans and links; code is left exactly as typed. */
export function parseInline(text: string): Inline[] {
  const inlines: Inline[] = [];
  text.split(/(`[^`\n]+`)/).forEach((part, index) => {
    if (index % 2 === 1) {
      inlines.push({ type: "code", text: part.slice(1, -1) });
      return;
    }
    for (const segment of linkify(part)) {
      inlines.push(
        segment.type === "link" ? segment : { type: "text", text: segment.text },
      );
    }
  });
  return inlines.filter((inline) => inline.text !== "");
}

/** Drops blank lines at both ends: the gap between blocks comes from styling, not text. */
function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && BLANK.test(lines[start])) start += 1;
  while (end > start && BLANK.test(lines[end - 1])) end -= 1;
  return lines.slice(start, end);
}

type Parsed = { block: Block; next: number };

function parseFence(lines: string[], from: number): Parsed {
  const body: string[] = [];
  let index = from + 1;
  while (index < lines.length && !FENCE.test(lines[index])) body.push(lines[index++]);
  // An unclosed fence runs to the end of the message, as it does while it is being typed.
  return { block: { type: "code", text: body.join("\n") }, next: index + 1 };
}

function parseQuote(lines: string[], from: number, depth: number): Parsed {
  const body: string[] = [];
  let index = from;
  for (let match = QUOTE.exec(lines[index] ?? ""); match; match = QUOTE.exec(lines[index] ?? "")) {
    body.push(match[1]);
    index += 1;
  }
  return { block: { type: "quote", blocks: parseLines(body, depth + 1) }, next: index };
}

const indentOf = (line: string): number => line.length - line.trimStart().length;

/**
 * An item's own lines: its first line, then anything indented under it (nested lists too).
 * Each line is looked at once, so a message of blank lines can't make this slow.
 */
function itemLines(lines: string[], from: number, marker: ListMarker): { lines: string[]; next: number } {
  const own = [marker.rest];
  const inset = marker.indent + 2;
  let index = from + 1;
  while (index < lines.length) {
    // Blank lines belong to the item only when indented text follows them.
    let end = index;
    while (end < lines.length && BLANK.test(lines[end])) end += 1;
    const following = lines[end];
    if (following === undefined || indentOf(following) < inset) break;
    for (; index < end; index += 1) own.push("");
    own.push(following.slice(inset));
    index = end + 1;
  }
  return { lines: own, next: index };
}

function parseList(lines: string[], from: number, first: ListMarker, depth: number): Parsed {
  const items: Block[][] = [];
  let index = from;
  for (;;) {
    const marker = listMarker(lines[index] ?? "");
    if (!marker || marker.ordered !== first.ordered) break;
    const item = itemLines(lines, index, marker);
    items.push(parseLines(item.lines, depth + 1));
    index = item.next;
    // "1. a", a blank line, "2. b" is still one list.
    let ahead = index;
    while (ahead < lines.length && BLANK.test(lines[ahead])) ahead += 1;
    if (ahead === index) continue;
    const resumes = listMarker(lines[ahead] ?? "");
    if (!resumes || resumes.ordered !== first.ordered) break;
    index = ahead;
  }
  return {
    block: { type: "list", ordered: first.ordered, start: first.number, items },
    next: index,
  };
}

function startsBlock(line: string, depth: number): boolean {
  if (FENCE.test(line)) return true;
  return depth < MAX_DEPTH && (QUOTE.test(line) || listMarker(line) !== null);
}

function parseLines(lines: string[], depth: number): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const marker = depth < MAX_DEPTH ? listMarker(line) : null;
    let parsed: Parsed | null = null;
    if (FENCE.test(line)) parsed = parseFence(lines, index);
    else if (depth < MAX_DEPTH && QUOTE.test(line)) parsed = parseQuote(lines, index, depth);
    else if (marker) parsed = parseList(lines, index, marker, depth);
    if (parsed) {
      blocks.push(parsed.block);
      index = parsed.next;
      continue;
    }
    // A paragraph keeps its own line breaks (including blank lines) until the next block.
    const text: string[] = [];
    while (index < lines.length && !startsBlock(lines[index], depth)) text.push(lines[index++]);
    const paragraph = trimBlankLines(text);
    if (paragraph.length > 0)
      blocks.push({ type: "paragraph", inlines: parseInline(paragraph.join("\n")) });
  }
  return blocks;
}

export function parseMessage(text: string): Block[] {
  return parseLines(text.replace(/\r\n?/g, "\n").split("\n"), 0);
}

/* ---------- replies ---------- */

/** Long messages are quoted only in part: the quote is context, not a copy. */
export const QUOTE_MAX_LENGTH = 280;

/** The message without the quote it opened with (its own reply to something earlier). */
export function withoutLeadingQuote(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  while (index < lines.length && QUOTE.test(lines[index])) index += 1;
  return index === 0 ? text : lines.slice(index).join("\n").trim();
}

/**
 * The "> " lines that start a reply to a message. Only its own words are quoted (not what it was
 * replying to), shortened at a word, and a file-only message is quoted by its file names.
 */
export function replyQuote(content: string, fileNames: readonly string[] = []): string {
  const own = withoutLeadingQuote(content).replace(/^[ \t]*```.*$/gm, "").trim();
  const source = own || fileNames.join(", ");
  if (!source) return "";
  const cut = source.length > QUOTE_MAX_LENGTH ? source.slice(0, QUOTE_MAX_LENGTH) : source;
  const space = cut.lastIndexOf(" ");
  const shortened =
    cut === source ? source : `${cut.slice(0, space > cut.length / 2 ? space : cut.length).trimEnd()}…`;
  return trimBlankLines(shortened.split("\n"))
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

/** Puts the quote at the top of the draft, in place of one it already started with. */
export function draftWithQuote(draft: string, quote: string): string {
  const rest = withoutLeadingQuote(draft).trim();
  if (!quote) return rest;
  return `${quote}\n\n${rest}`;
}

/* ---------- plain text ---------- */

function inlineText(inlines: Inline[]): string {
  return inlines.map((inline) => inline.text).join("");
}

function blockText(block: Block): string {
  if (block.type === "paragraph") return inlineText(block.inlines);
  if (block.type === "code") return block.text;
  if (block.type === "quote") return block.blocks.map(blockText).join(" ");
  return block.items.map((item) => item.map(blockText).join(" ")).join(", ");
}

/** One line of what a message says, for previews: the reply rather than what it quotes. */
export function plainText(text: string): string {
  const reply = withoutLeadingQuote(text) || text;
  return parseMessage(reply).map(blockText).join(" ").replace(/\s+/g, " ").trim();
}
