import { describe, expect, it } from "vitest";
import { linkify } from "./linkify.js";

describe("linkify", () => {
  it("returns plain text as a single segment", () => {
    expect(linkify("Hello there")).toEqual([{ type: "text", text: "Hello there" }]);
    expect(linkify("")).toEqual([]);
  });

  it("finds http and https links inside text", () => {
    expect(linkify("See https://example.com/a?b=1#c now")).toEqual([
      { type: "text", text: "See " },
      { type: "link", text: "https://example.com/a?b=1#c", href: "https://example.com/a?b=1#c" },
      { type: "text", text: " now" },
    ]);
    expect(linkify("http://x.io")).toEqual([
      { type: "link", text: "http://x.io", href: "http://x.io/" },
    ]);
  });

  it("adds https to www links", () => {
    expect(linkify("go to www.example.com")).toEqual([
      { type: "text", text: "go to " },
      { type: "link", text: "www.example.com", href: "https://www.example.com/" },
    ]);
  });

  it("turns email addresses into mailto links", () => {
    expect(linkify("Write to help@example.co.uk.")).toEqual([
      { type: "text", text: "Write to " },
      { type: "link", text: "help@example.co.uk", href: "mailto:help@example.co.uk" },
      { type: "text", text: "." },
    ]);
  });

  it("leaves trailing punctuation out of the link", () => {
    expect(linkify("Is it https://example.com/page?")).toEqual([
      { type: "text", text: "Is it " },
      { type: "link", text: "https://example.com/page", href: "https://example.com/page" },
      { type: "text", text: "?" },
    ]);
    expect(linkify('"https://example.com",')).toEqual([
      { type: "text", text: '"' },
      { type: "link", text: "https://example.com", href: "https://example.com/" },
      { type: "text", text: '",' },
    ]);
  });

  it("keeps balanced parentheses but drops a wrapping one", () => {
    expect(linkify("(see https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      { type: "text", text: "(see " },
      {
        type: "link",
        text: "https://en.wikipedia.org/wiki/Foo_(bar)",
        href: "https://en.wikipedia.org/wiki/Foo_(bar)",
      },
      { type: "text", text: ")" },
    ]);
  });

  it("handles several links and newlines", () => {
    const segments = linkify("a https://a.com\nb www.b.com");
    expect(segments.filter((s) => s.type === "link").map((s) => s.text)).toEqual([
      "https://a.com",
      "www.b.com",
    ]);
    expect(segments.map((s) => s.text).join("")).toBe("a https://a.com\nb www.b.com");
  });

  it("does not link other schemes or bare words", () => {
    expect(linkify("javascript:alert(1) ftp://x.com example.com")).toEqual([
      { type: "text", text: "javascript:alert(1) ftp://x.com example.com" },
    ]);
  });

  it("does not link a scheme with no host", () => {
    expect(linkify("https:// and https://.")).toEqual([
      { type: "text", text: "https:// and https://." },
    ]);
  });
});
