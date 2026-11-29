import { describe, expect, it } from "vitest";
import {
  draftWithQuote,
  parseInline,
  parseMessage,
  plainText,
  replyQuote,
  withoutLeadingQuote,
} from "./markdown.js";

/** A numbered item as the composer types it: "1." and a no-break space. */
const n = (number: number) => `${number}.\u00A0`;
const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({ type: "paragraph", inlines: [text(value)] });

describe("parseInline", () => {
  it("keeps text and code exactly as typed", () => {
    expect(parseInline("run `a -> b` -> done")).toEqual([
      text("run "),
      { type: "code", text: "a -> b" },
      text(" -> done"),
    ]);
  });

  it("finds links outside code but not inside it", () => {
    expect(parseInline("see https://x.io or `https://y.io`")).toEqual([
      text("see "),
      { type: "link", text: "https://x.io", href: "https://x.io/" },
      text(" or "),
      { type: "code", text: "https://y.io" },
    ]);
  });

  it("leaves a lone backtick as text", () => {
    expect(parseInline("it's `not code")).toEqual([text("it's `not code")]);
  });
});

describe("parseMessage", () => {
  it("keeps plain messages as one paragraph with their line breaks", () => {
    expect(parseMessage("Hi,\n\nthanks!")).toEqual([paragraph("Hi,\n\nthanks!")]);
  });

  it("reads bullet lists typed as •", () => {
    expect(parseMessage("Steps:\n• one\n• two\nDone")).toEqual([
      paragraph("Steps:"),
      {
        type: "list",
        ordered: false,
        start: 1,
        items: [[paragraph("one")], [paragraph("two")]],
      },
      paragraph("Done"),
    ]);
  });

  it("leaves pasted - , * and 1. lines as text", () => {
    expect(parseMessage("- one\n* two\n1. three")).toEqual([paragraph("- one\n* two\n1. three")]);
  });

  it("reads typed numbered lists from their first number, across blank lines", () => {
    expect(parseMessage(`${n(3)}three\n\n${n(4)}four`)).toEqual([
      {
        type: "list",
        ordered: true,
        start: 3,
        items: [[paragraph("three")], [paragraph("four")]],
      },
    ]);
  });

  it("nests an indented list inside an item", () => {
    expect(parseMessage(`${n(1)}Open settings\n  • Billing\n${n(2)}Save`)).toEqual([
      {
        type: "list",
        ordered: true,
        start: 1,
        items: [
          [
            paragraph("Open settings"),
            { type: "list", ordered: false, start: 1, items: [[paragraph("Billing")]] },
          ],
          [paragraph("Save")],
        ],
      },
    ]);
  });

  it("does not read an arrow or a negative number as a list", () => {
    expect(parseMessage("-> next\n-5 degrees")).toEqual([paragraph("-> next\n-5 degrees")]);
  });

  it("reads quotes, with Markdown inside them", () => {
    expect(parseMessage("> asked\n> • a\n\nanswer")).toEqual([
      {
        type: "quote",
        blocks: [
          paragraph("asked"),
          { type: "list", ordered: false, start: 1, items: [[paragraph("a")]] },
        ],
      },
      paragraph("answer"),
    ]);
  });

  it("reads fenced code verbatim, even unclosed", () => {
    expect(parseMessage("Try:\n```js\nconst a = b -> c;\n- not a list\n```\nok")).toEqual([
      paragraph("Try:"),
      { type: "code", text: "const a = b -> c;\n- not a list" },
      paragraph("ok"),
    ]);
    expect(parseMessage("```\nopen")).toEqual([{ type: "code", text: "open" }]);
  });

  it("stops nesting quotes past a limit", () => {
    const blocks = parseMessage(">>>>>> deep");
    let depth = 0;
    let current = blocks[0];
    while (current?.type === "quote") {
      depth += 1;
      current = current.blocks[0];
    }
    expect(depth).toBe(4);
    expect(current).toEqual(paragraph(">> deep"));
  });

  it("handles Windows line endings", () => {
    expect(parseMessage("• a\r\n• b")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[paragraph("a")], [paragraph("b")]] },
    ]);
  });
});

describe("replies", () => {
  it("quotes a message line by line", () => {
    expect(replyQuote("Is it\n\nfixed?")).toBe("> Is it\n>\n> fixed?");
  });

  it("quotes only the message's own words, not what it replied to", () => {
    expect(replyQuote("> old question\n\nnew answer")).toBe("> new answer");
  });

  it("shortens long messages at a word", () => {
    const quote = replyQuote(`${"word ".repeat(100)}end`);
    expect(quote.length).toBeLessThan(300);
    expect(quote.endsWith("word…")).toBe(true);
  });

  it("quotes a file-only message by its file names", () => {
    expect(replyQuote("", ["a.png", "b.pdf"])).toBe("> a.png, b.pdf");
    expect(replyQuote("")).toBe("");
  });

  it("puts the quote above the draft, replacing an earlier one", () => {
    expect(draftWithQuote("", "> a")).toBe("> a\n\n");
    expect(draftWithQuote("> a\n\nhello", "> b")).toBe("> b\n\nhello");
  });

  it("drops a leading quote", () => {
    expect(withoutLeadingQuote("> q\nreply")).toBe("reply");
    expect(withoutLeadingQuote("no quote")).toBe("no quote");
  });
});

describe("plainText", () => {
  it("gives the reply's own words for previews", () => {
    expect(plainText("> What about billing?\n\nGo to Settings -> Billing")).toBe(
      "Go to Settings -> Billing",
    );
  });

  it("flattens lists and code", () => {
    expect(plainText(`Do:\n${n(1)}\`npm i\`\n${n(2)}restart`)).toBe("Do: npm i, restart");
  });

  it("keeps a message that is only a quote", () => {
    expect(plainText("> just this")).toBe("just this");
  });
});
