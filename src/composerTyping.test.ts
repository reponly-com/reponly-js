import { describe, expect, it } from "vitest";
import { typedEdit } from "./composerTyping.js";

const NB = " ";

/** Types `char` at the end of `text`, as the input event reports it. */
const type = (text: string, char: string) => typedEdit(text + char, text.length + 1, "insertText", char);
/** Presses Enter at the end of `text`. */
const enter = (text: string) => typedEdit(`${text}\n`, text.length + 1, "insertLineBreak", null);

describe("typedEdit: arrows", () => {
  it("turns typed -> and <- into arrows", () => {
    expect(type("Settings -", ">")).toEqual({ value: "Settings →", cursor: 10 });
    expect(type("back <", "-")).toEqual({ value: "back ←", cursor: 6 });
  });

  it("turns <-> typed in order into a double arrow", () => {
    const left = type("a <", "-");
    expect(left?.value).toBe("a ←");
    expect(type(left?.value ?? "", ">")).toEqual({ value: "a ↔", cursor: 3 });
  });

  it("converts in the middle of the text, keeping what follows", () => {
    expect(typedEdit("a -> b", 4, "insertText", ">")).toEqual({ value: "a → b", cursor: 3 });
  });

  it("leaves pasted, dropped and autocompleted text alone", () => {
    expect(typedEdit("a ->", 4, "insertFromPaste", "->")).toBeNull();
    expect(typedEdit("a ->", 4, "insertFromDrop", null)).toBeNull();
    expect(typedEdit("a ->", 4, "insertReplacementText", ">")).toBeNull();
  });

  it("ignores other characters and text without an arrow", () => {
    expect(type("a -", "x")).toBeNull();
    expect(type("a ", ">")).toBeNull();
    expect(type("a -", "-")).toBeNull();
  });

  it("leaves code alone", () => {
    expect(type("run `a -", ">")).toBeNull();
    expect(type("```\nconst f = () =", ">")).toBeNull();
    expect(type("```js\nx\n```\nthen -", ">")?.value).toBe("```js\nx\n```\nthen →");
    expect(type("`code` then -", ">")?.value).toBe("`code` then →");
  });
});

describe("typedEdit: lists", () => {
  it("turns * and - at the start of a line into a bullet", () => {
    expect(type("*", " ")).toEqual({ value: "• ", cursor: 2 });
    expect(type("Steps:\n  -", " ")).toEqual({ value: "Steps:\n  • ", cursor: 11 });
  });

  it("marks a typed number with a no-break space", () => {
    expect(type("1.", " ")).toEqual({ value: `1.${NB}`, cursor: 3 });
    expect(type("Then\n12.", " ")?.value).toBe(`Then\n12.${NB}`);
  });

  it("leaves markers that aren't at the start of a line", () => {
    expect(type("a -", " ")).toBeNull();
    expect(type("version 1.", " ")).toBeNull();
    expect(type("**", " ")).toBeNull();
  });

  it("continues a list on Enter", () => {
    expect(enter("• one")).toEqual({ value: "• one\n• ", cursor: 8 });
    expect(enter(`  • one`)?.value).toBe("  • one\n  • ");
    expect(enter(`1.${NB}one`)).toEqual({ value: `1.${NB}one\n2.${NB}`, cursor: 10 });
  });

  it("ends the list on Enter in an empty item", () => {
    expect(enter("• one\n• ")).toEqual({ value: "• one\n", cursor: 6 });
    expect(enter(`1.${NB}one\n2.${NB}`)).toEqual({ value: `1.${NB}one\n`, cursor: 7 });
  });

  it("keeps text after the cursor when splitting an item", () => {
    expect(typedEdit("• one\ntwo", 6, "insertLineBreak", null)).toEqual({
      value: "• one\n• two",
      cursor: 8,
    });
  });

  it("does nothing on Enter after other lines, a pasted 1. or in code", () => {
    expect(enter("plain")).toBeNull();
    expect(enter("1. pasted")).toBeNull();
    expect(enter("```\n• not a list")).toBeNull();
    expect(type("```\n-", " ")).toBeNull();
  });
});
