import { describe, expect, it } from "vitest";
import {
  cssUrls,
  isTransparentColor,
  isXmlSafeAttribute,
  pickFontFaces,
  replaceCssUrls,
  screenshotFileName,
  shiftedTranslate,
  xmlSafeText,
} from "./screenshotText.js";

describe("screenshotFileName", () => {
  it("stamps the local date and time", () => {
    expect(screenshotFileName(new Date(2026, 11, 2, 9, 5, 7), "png")).toBe(
      "screenshot-2026-12-02-090507.png",
    );
    expect(screenshotFileName(new Date(2026, 0, 31, 23, 59, 0), "jpg")).toBe(
      "screenshot-2026-01-31-235900.jpg",
    );
  });
});

describe("isXmlSafeAttribute", () => {
  it("keeps ordinary and namespaced SVG attributes", () => {
    for (const name of ["class", "data-id", "aria-label", "xlink:href", "xml:lang", "xmlns", "_x"])
      expect(isXmlSafeAttribute(name)).toBe(true);
  });
  it("drops names HTML allows but XML doesn't", () => {
    for (const name of ["@click", ":class", "x-on:click", "v-bind:title", "[value]", "#ref", "1a"])
      expect(isXmlSafeAttribute(name)).toBe(false);
  });
});

describe("xmlSafeText", () => {
  it("removes control characters XML forbids and keeps the rest", () => {
    expect(xmlSafeText("a\u0000b\u0008c\u000Bd\tline\nnext\r")).toBe("abcd\tline\nnext\r");
    expect(xmlSafeText("Привет 👋")).toBe("Привет 👋");
    expect(xmlSafeText("half \uD83D and \uDC4B")).toBe("half  and ");
  });
});

describe("cssUrls", () => {
  it("reads quoted and unquoted urls", () => {
    expect(
      cssUrls(`url("a.png"), linear-gradient(red, blue), url('b c.svg'), url(/d.woff2) format("woff2")`),
    ).toEqual(["a.png", "b c.svg", "/d.woff2"]);
  });
  it("finds nothing in values without urls", () => {
    expect(cssUrls("none")).toEqual([]);
    expect(cssUrls("")).toEqual([]);
  });
});

describe("replaceCssUrls", () => {
  it("swaps each url for its copy and fetch failures for none", () => {
    const copies: Record<string, string> = { "https://x.test/a.png": "data:image/png;base64,AA" };
    expect(
      replaceCssUrls(
        `url("https://x.test/a.png"), url("https://x.test/missing.png"), linear-gradient(red, blue)`,
        (url) => copies[url] ?? null,
      ),
    ).toBe(`url("data:image/png;base64,AA"), none, linear-gradient(red, blue)`);
  });
});

describe("shiftedTranslate", () => {
  it("moves an element up and left by its parent's scroll", () => {
    expect(shiftedTranslate("none", 0, 120)).toBe("0px -120px");
    expect(shiftedTranslate("", 30, 0)).toBe("-30px 0px");
  });
  it("adds to the element's own translate", () => {
    expect(shiftedTranslate("10px", 0, 50)).toBe("calc(10px - 0px) calc(0px - 50px)");
    expect(shiftedTranslate("-50% 4px 2px", 5, 6)).toBe("calc(-50% - 5px) calc(4px - 6px) 2px");
  });
  it("keeps calc() values whole", () => {
    expect(shiftedTranslate("calc(50% + 2px) 3px", 0, 10)).toBe(
      "calc(calc(50% + 2px) - 0px) calc(3px - 10px)",
    );
  });
});

describe("isTransparentColor", () => {
  it("tells see-through colours apart", () => {
    expect(isTransparentColor("transparent")).toBe(true);
    expect(isTransparentColor("rgba(0, 0, 0, 0)")).toBe(true);
    expect(isTransparentColor("")).toBe(true);
    expect(isTransparentColor("rgb(255, 255, 255)")).toBe(false);
    expect(isTransparentColor("rgba(0, 0, 0, 0.5)")).toBe(false);
  });
});

describe("pickFontFaces", () => {
  const face = (weight: string, unicodeRange: string, family = '"Inter"', style = "normal") => ({
    family,
    style,
    weight,
    unicodeRange,
  });

  it("keeps only the faces the page loaded", () => {
    const rules = [
      face("400", "U+0000-00FF, U+0131"),
      face("400", "U+0460-052F"),
      face("700", "U+0000-00FF, U+0131"),
      face("400", "", "Other"),
    ];
    const loaded = [face("400", "U+0-FF, U+131", "Inter")];
    expect([...pickFontFaces(rules, loaded)]).toEqual([0]);
  });

  it("treats keyword weights and missing ranges like the browser does", () => {
    const rules = [face("bold", ""), face("normal", "")];
    const loaded = [face("700", "U+0-10FFFF", "inter")];
    expect([...pickFontFaces(rules, loaded)]).toEqual([0]);
  });

  it("falls back to every subset of a loaded weight when no range matches", () => {
    const rules = [face("400", "U+0000-00FF"), face("400", "U+0100-024F"), face("700", "U+0000-00FF")];
    const loaded = [face("400", "U+0-FF,U+100-24F,U+2000")];
    expect([...pickFontFaces(rules, loaded)]).toEqual([0, 1]);
  });

  it("keeps nothing when no font is loaded", () => {
    expect(pickFontFaces([face("400", "")], []).size).toBe(0);
  });
});
