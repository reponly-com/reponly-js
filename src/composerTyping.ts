/**
 * What typing in a composer turns into, so arrows and lists come from the keyboard only: pasted
 * or dropped text, and text inside `code` or a ``` block, stays exactly as it is.
 *
 * - "->" becomes "→", "<-" "←" and "<->" "↔".
 * - "* " or "- " at the start of a line becomes "• " (a bullet item).
 * - "1. " at the start of a line keeps its look, but the space becomes a no-break space: that
 *   invisible mark is what makes it a numbered item (see markdown.ts), so a pasted "1. " stays text.
 * - Enter after an item starts the next one ("• ", or the next number); Enter on an empty item
 *   ends the list.
 *
 * Pure: call it from your textarea's input event and apply the result (see the README).
 */

/** Marks a typed numbered item: "1." then this, never a plain space. */
export const NUMBER_MARK = " ";
export const BULLET = "•";

export type TypedEdit = { value: string; cursor: number };

/** What the text just before the cursor ends with, and what it becomes. "←>" is "<->" typed. */
const TYPED_ARROWS: ReadonlyArray<readonly [string, string]> = [
  ["←>", "↔"],
  ["->", "→"],
  ["<-", "←"],
];

const FENCE_LINE = /^\s*```/;
const TYPED_BULLET = /^(\s*)[*-] $/;
const TYPED_NUMBER = /^(\s*)(\d{1,9})\. $/;
const BULLET_ITEM = new RegExp(`^(\\s*)${BULLET} (.*)$`);
const NUMBER_ITEM = new RegExp(`^(\\s*)(\\d{1,9})\\.${NUMBER_MARK}(.*)$`);
const LINE_BREAKS = new Set(["insertLineBreak", "insertParagraph"]);

/** Inside a ``` block, or between backticks on the cursor's line. */
function inCode(before: string): boolean {
  const lines = before.split("\n");
  const current = lines[lines.length - 1] ?? "";
  const fences = lines.slice(0, -1).filter((line) => FENCE_LINE.test(line)).length;
  if (fences % 2 === 1 || FENCE_LINE.test(current)) return true;
  return (current.split("`").length - 1) % 2 === 1;
}

/** Swaps the `length` characters before the cursor for `replacement`. */
function replaceBefore(value: string, cursor: number, length: number, replacement: string): TypedEdit {
  const start = cursor - length;
  return {
    value: `${value.slice(0, start)}${replacement}${value.slice(cursor)}`,
    cursor: start + replacement.length,
  };
}

function arrow(value: string, cursor: number, before: string): TypedEdit | null {
  const match = TYPED_ARROWS.find(([typed]) => before.endsWith(typed));
  return match ? replaceBefore(value, cursor, match[0].length, match[1]) : null;
}

/** "* ", "- " or "1. " just typed at the start of a line. */
function listMarker(value: string, cursor: number, line: string): TypedEdit | null {
  const bullet = TYPED_BULLET.exec(line);
  if (bullet) return replaceBefore(value, cursor, 2, `${BULLET} `);
  return TYPED_NUMBER.test(line) ? replaceBefore(value, cursor, 1, NUMBER_MARK) : null;
}

/** Enter just pressed: the line above was an item, so continue the list, or end it if empty. */
function nextItem(value: string, cursor: number, before: string): TypedEdit | null {
  const lines = before.split("\n");
  if (lines.length < 2 || lines[lines.length - 1] !== "") return null;
  const previous = lines[lines.length - 2] ?? "";
  const bullet = BULLET_ITEM.exec(previous);
  const number = NUMBER_ITEM.exec(previous);
  const content = bullet?.[2] ?? number?.[3];
  if (content === undefined) return null;
  if (!content.trim()) return replaceBefore(value, cursor, previous.length + 1, "");
  const indent = (bullet ?? number)?.[1] ?? "";
  const marker = bullet ? `${BULLET} ` : `${Number(number?.[2]) + 1}.${NUMBER_MARK}`;
  return replaceBefore(value, cursor, 0, `${indent}${marker}`);
}

/**
 * The text after what was just typed, or null to leave it alone. `inputType` and `data` come
 * from the input event: "insertText" with the typed character, or a line break for Enter.
 */
export function typedEdit(
  value: string,
  cursor: number,
  inputType: string | undefined,
  data: string | null | undefined,
): TypedEdit | null {
  const before = value.slice(0, cursor);
  const lineBreak = inputType !== undefined && LINE_BREAKS.has(inputType);
  if (!lineBreak && inputType !== "insertText") return null;
  if (inCode(lineBreak ? before.slice(0, -1) : before)) return null;
  if (lineBreak) return nextItem(value, cursor, before);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  if (data === ">" || data === "-") return arrow(value, cursor, before);
  if (data === " ") return listMarker(value, cursor, line);
  return null;
}
