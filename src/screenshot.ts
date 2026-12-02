/**
 * A screenshot of what the visitor sees on the page, drawn by the browser from the page's own
 * HTML and CSS: no permission prompt, nothing to install. Leave your chat UI out with `exclude`.
 *
 * The page is copied as it is now (form values, canvases, video frames, scrolled containers,
 * fixed and sticky elements where they sit on screen), its stylesheets, fonts and visible
 * images are inlined, and the copy is drawn through an SVG <foreignObject>, cropped to the
 * viewport. Password fields are masked and elements marked `data-reponly-ignore` are hidden.
 * Other sites' images that don't allow CORS, iframes and web components' shadow content come
 * out empty.
 *
 * Dependency-free. Reponly's hosted widget takes its screenshots with this same code.
 */
import { createInliner, pageCss, type Inliner } from "./screenshotResources.js";
import {
  SCREENSHOT_IGNORE_ATTRIBUTE,
  cssUrls,
  isTransparentColor,
  isXmlSafeAttribute,
  replaceCssUrls,
  screenshotFileName,
  shiftedTranslate,
  xmlSafeText,
} from "./screenshotText.js";

export { SCREENSHOT_IGNORE_ATTRIBUTE } from "./screenshotText.js";

export type ScreenshotOptions = {
  /** What to leave out, such as your chat UI: elements or CSS selectors. They keep their space. */
  exclude?: ReadonlyArray<Element | string>;
  /** Image pixels per CSS pixel. Defaults to the screen's, at most 2. */
  scale?: number;
  /** Larger pictures are saved as JPEG, then at half size. Defaults to 10 MB, the upload limit. */
  maxBytes?: number;
};

const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
/** Never halve a picture below this width to make it fit. */
const MIN_WIDTH = 320;
/** The page colour browsers use for dark-scheme pages without one of their own. */
const DARK_CANVAS = "#121212";
const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** Marks copied elements that get a CSS override (an inlined background, say). */
const SHOT_ATTRIBUTE = "data-reponly-shot";
const SKIPPED_TAGS = new Set(["script", "style", "link", "meta", "title", "base", "noscript", "template"]);
const URL_PROPERTIES = [
  "background-image",
  "mask-image",
  "-webkit-mask-image",
  "list-style-image",
  "border-image-source",
];
const PSEUDOS = ["", "::before", "::after"];
/** Animations would be drawn at their first frame (an entrance animation is still invisible). */
const STILL_CSS =
  "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";
const ENCODINGS = [
  { type: "image/png", extension: "png", quality: undefined },
  { type: "image/jpeg", extension: "jpg", quality: 0.85 },
  { type: "image/jpeg", extension: "jpg", quality: 0.7 },
] as const;

type Point = { x: number; y: number };
/** A scrolled container: how far, and whether its absolutely placed children scroll with it. */
type Scroll = Point & { holdsPositioned: boolean };
type View = Point & { width: number; height: number; pageWidth: number; pageHeight: number };
type Override = { id: string; pseudo: string; property: string; value: string };
type PendingImage = { copy: Element; src: string; width: number; height: number };

type Capture = {
  /** Elements made here load nothing and run no custom element code. */
  doc: Document;
  view: View;
  excluded: ReadonlySet<Element>;
  /** Scrolled containers inside the page. */
  scrolls: Map<Element, Scroll>;
  /** Children moved by their container's scroll in the copy: they hold positioned content. */
  shifted: Set<Element>;
  images: PendingImage[];
  overrides: Override[];
  ids: number;
};

/**
 * A screenshot of the visible part of the page, as a PNG file (JPEG when the PNG would be over
 * `maxBytes`). Upload it with `uploadAttachment`. Rejects when the browser can't draw the page.
 */
export async function captureScreenshot(options: ScreenshotOptions = {}): Promise<File> {
  if (typeof document === "undefined") throw new Error("Screenshots can only be taken in a browser.");
  const view = currentView();
  const background = pageBackground();
  const capture: Capture = {
    doc: document.implementation.createHTMLDocument(""),
    view,
    excluded: excludedElements(options.exclude),
    scrolls: new Map(),
    shifted: new Set(),
    images: [],
    overrides: [],
    ids: 0,
  };
  // Copied in one go, before anything is awaited: the page exactly as the visitor sees it now.
  const root = copyNode(document.documentElement, capture) as Element;
  const inline = createInliner();
  const [css, overrides] = await Promise.all([
    pageCss(inline),
    overrideCss(capture, inline),
    inlineImages(capture, inline),
  ]);
  addHead(root, [css, overrides, STILL_CSS].join("\n"), capture.doc);
  // The page's width (not the document's) so it lays out the same; html never scrolls here.
  addStyle(root, [`width:${view.width}px`, "overflow:visible"]);
  const canvas = await draw(svgOf(root, view), view, scaleOf(options.scale), background);
  return encode(canvas, options.maxBytes ?? DEFAULT_MAX_BYTES);
}

function currentView(): View {
  const root = document.documentElement;
  const scroller = document.scrollingElement ?? root;
  const width = root.clientWidth || window.innerWidth;
  const height = root.clientHeight || window.innerHeight;
  return {
    x: window.scrollX,
    y: window.scrollY,
    width,
    height,
    pageWidth: Math.max(scroller.scrollWidth, width),
    pageHeight: Math.max(scroller.scrollHeight, height),
  };
}

/** Painted under the page, which may leave parts of the canvas see-through. */
function pageBackground(): string {
  for (const element of [document.documentElement, document.body]) {
    const color = element ? getComputedStyle(element).backgroundColor : "";
    if (!isTransparentColor(color)) return color;
  }
  // No colour of its own: the browser's, which is dark on dark-scheme pages.
  const scheme = getComputedStyle(document.documentElement).colorScheme;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const dark = /dark/.test(scheme) && (!/light/.test(scheme) || prefersDark);
  return dark ? DARK_CANVAS : "#ffffff";
}

const scaleOf = (scale: number | undefined) =>
  Math.min(Math.max(scale ?? Math.min(window.devicePixelRatio || 1, 2), 0.25), 4);

function excludedElements(exclude: ScreenshotOptions["exclude"] = []): Set<Element> {
  const elements = new Set<Element>();
  for (const item of exclude) {
    if (typeof item === "string") document.querySelectorAll(item).forEach((el) => elements.add(el));
    else elements.add(item);
  }
  return elements;
}

/* ---------- copying the page ---------- */

function copyNode(node: Node, capture: Capture): Node | null {
  if (node.nodeType === Node.TEXT_NODE)
    return capture.doc.createTextNode(xmlSafeText(node.nodeValue ?? ""));
  if (!(node instanceof Element) || SKIPPED_TAGS.has(node.localName)) return null;
  // Its <img> shows the picture the browser chose; the sources would override the copy.
  if (node.localName === "source" && node.parentElement?.localName === "picture") return null;
  const { copy, leaf } = copyElement(node, capture);
  if (leaf) return copy;
  if (node instanceof HTMLTextAreaElement) {
    copy.textContent = xmlSafeText(node.value);
    return copy;
  }
  for (const child of Array.from(node.childNodes)) {
    const childCopy = copyNode(child, capture);
    if (childCopy) copy.appendChild(childCopy);
  }
  return copy;
}

function copyElement(el: Element, capture: Capture): { copy: Element; leaf: boolean } {
  const style = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  if (capture.excluded.has(el) || el.hasAttribute(SCREENSHOT_IGNORE_ATTRIBUTE))
    return { copy: emptyBox(el, style, rect, capture), leaf: true };
  const visible = intersects(rect, capture.view);
  const frame = visible ? framePicture(el, capture.doc) : null;
  const copy = frame ?? (capture.doc.importNode(el, false) as Element);
  if (frame) copyAttributes(el, frame);
  safeAttributes(copy);
  const declarations = placement(el, style, rect, capture);
  if (frame && el instanceof HTMLElement)
    declarations.push(`width:${el.offsetWidth}px`, `height:${el.offsetHeight}px`);
  noteScroll(el, style, capture);
  copyFormState(el, copy);
  if (el instanceof HTMLImageElement) copyImage(el, copy, visible, capture);
  if (visible) noteUrls(el, style, copy, capture);
  addStyle(copy, declarations);
  return { copy, leaf: frame !== null };
}

/** Attributes valid in XML, with values XML can hold: one bad character spoils the picture. */
function safeAttributes(copy: Element): void {
  for (const { name, value } of Array.from(copy.attributes)) {
    if (!isXmlSafeAttribute(name)) copy.removeAttribute(name);
    else if (xmlSafeText(value) !== value) copy.setAttribute(name, xmlSafeText(value));
  }
}

/**
 * Left out (the chat, private details): an empty box of the same size. Nothing inside is copied,
 * so no page rule can make it visible, and the page keeps its layout.
 */
function emptyBox(el: Element, style: CSSStyleDeclaration, rect: DOMRect, capture: Capture): Element {
  const box = capture.doc.importNode(el, false) as Element;
  safeAttributes(box);
  box.setAttribute(SCREENSHOT_IGNORE_ATTRIBUTE, "");
  const width = el instanceof HTMLElement ? el.offsetWidth : rect.width;
  const height = el instanceof HTMLElement ? el.offsetHeight : rect.height;
  addStyle(box, [
    ...placement(el, style, rect, capture),
    ...(style.display === "inline" ? ["display:inline-block"] : []),
    `width:${width}px`,
    `height:${height}px`,
    "box-sizing:border-box",
    "visibility:hidden",
  ]);
  return box;
}

const intersects = (rect: DOMRect, view: View) =>
  (rect.width > 0 || rect.height > 0) &&
  rect.bottom >= 0 &&
  rect.right >= 0 &&
  rect.top <= view.height &&
  rect.left <= view.width;

/** Copied declarations win over the page's CSS, as the element is drawn where it is now. */
function addStyle(copy: Element, declarations: string[]): void {
  if (declarations.length === 0) return;
  const own = copy.getAttribute("style");
  const added = declarations.map((declaration) => `${declaration}!important`).join(";");
  copy.setAttribute("style", own ? `${own};${added}` : added);
}

function copyAttributes(from: Element, to: Element): void {
  for (const { name, value } of Array.from(from.attributes)) {
    if (!["src", "poster", "srcset"].includes(name) && isXmlSafeAttribute(name))
      to.setAttribute(name, value);
  }
}

/** A canvas or video's current frame as a picture; null when the browser won't share it. */
function framePicture(el: Element, doc: Document): Element | null {
  if (!(el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement)) return null;
  try {
    const source = el instanceof HTMLCanvasElement ? el : videoFrame(el);
    if (!source || source.width === 0 || source.height === 0) return null;
    const picture = doc.createElementNS(HTML_NS, "img");
    picture.setAttribute("src", source.toDataURL());
    return picture;
  } catch {
    // A canvas holding another site's pictures (or a protected video) can't be read.
    return null;
  }
}

function videoFrame(video: HTMLVideoElement): HTMLCanvasElement | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  return canvas;
}

/** Fixed and sticky elements, and children of scrolled containers, where they are on screen. */
function placement(el: Element, style: CSSStyleDeclaration, rect: DOMRect, capture: Capture): string[] {
  if (style.position === "fixed") return fixedPlacement(el, rect, capture);
  const declarations = /sticky/.test(style.position) ? stickyPlacement(el, rect) : [];
  const scroll = el.parentElement ? capture.scrolls.get(el.parentElement) : undefined;
  // An absolutely placed child measured from outside the container doesn't scroll with it.
  if (scroll && (scroll.holdsPositioned || style.position !== "absolute")) {
    capture.shifted.add(el);
    const translate = shiftedTranslate(style.getPropertyValue("translate"), scroll.x, scroll.y);
    declarations.push(`translate:${translate}`);
  }
  return declarations;
}

/**
 * The copy is drawn from the top of the document and never scrolls, so a fixed element would
 * be drawn at the top of the page: it is placed absolutely where it is on screen now.
 */
function fixedPlacement(el: Element, rect: DOMRect, capture: Capture): string[] {
  const origin = containingBlockOrigin(el, capture);
  return [
    "position:absolute",
    `top:${rect.top - origin.y}px`,
    `left:${rect.left - origin.x}px`,
    "right:auto",
    "bottom:auto",
    `width:${rect.width}px`,
    `height:${rect.height}px`,
    "margin:0",
    "box-sizing:border-box",
    "transform:none",
    "translate:none",
    "rotate:none",
    "scale:none",
  ];
}

const POSITIONING_PROPERTIES = ["transform", "translate", "rotate", "scale", "filter", "perspective"];

/** Whether absolutely positioned descendants are placed from this element's box. */
const holdsPositioned = (style: CSSStyleDeclaration) =>
  style.position !== "static" ||
  POSITIONING_PROPERTIES.some((property) => {
    const value = style.getPropertyValue(property);
    return Boolean(value) && value !== "none";
  }) ||
  /paint|layout|strict|content/.test(style.contain) ||
  /transform|perspective|filter/.test(style.willChange);

/** Where the copy measures an absolutely placed element from, in viewport pixels. */
function containingBlockOrigin(el: Element, capture: Capture): Point {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (parent === document.documentElement) break;
    if (capture.shifted.has(parent) || holdsPositioned(getComputedStyle(parent))) {
      const box = parent.getBoundingClientRect();
      return { x: box.left + parent.clientLeft, y: box.top + parent.clientTop };
    }
  }
  return { x: -capture.view.x, y: -capture.view.y };
}

/**
 * A stuck sticky element (a header, say) would be drawn where it started: it is moved by how
 * far it is stuck from there, measured by unsticking it for a moment (never painted).
 */
function stickyPlacement(el: Element, stuck: DOMRect): string[] {
  if (!(el instanceof HTMLElement)) return [];
  // Through the CSSOM both ways: a strict CSP may block writing the style attribute itself.
  const position = el.style.getPropertyValue("position");
  const priority = el.style.getPropertyPriority("position");
  let free: DOMRect;
  try {
    el.style.setProperty("position", "static", "important");
    free = el.getBoundingClientRect();
  } finally {
    if (position) el.style.setProperty("position", position, priority);
    else el.style.removeProperty("position");
  }
  return [
    "position:relative",
    `top:${stuck.top - free.top}px`,
    `left:${stuck.left - free.left}px`,
    "bottom:auto",
    "right:auto",
  ];
}

function noteScroll(el: Element, style: CSSStyleDeclaration, capture: Capture): void {
  if (el === document.scrollingElement) return; // The crop shows the page's own scroll.
  if (style.overflowX === "visible" && style.overflowY === "visible") return;
  if (el.scrollTop || el.scrollLeft)
    capture.scrolls.set(el, {
      x: el.scrollLeft,
      y: el.scrollTop,
      holdsPositioned: holdsPositioned(style),
    });
}

/** The same for every password, so not even its length shows. */
const PASSWORD_MASK = "••••••••";

/** Typed values live in properties, which copies don't keep. Passwords are never copied. */
function copyFormState(el: Element, copy: Element): void {
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox" || el.type === "radio") copy.toggleAttribute("checked", el.checked);
    else if (el.type === "password")
      copy.setAttribute("value", el.value ? PASSWORD_MASK : "");
    else if (el.type !== "file") copy.setAttribute("value", xmlSafeText(el.value));
  } else if (el instanceof HTMLOptionElement) {
    copy.toggleAttribute("selected", el.selected);
  }
}

function copyImage(el: HTMLImageElement, copy: Element, visible: boolean, capture: Capture): void {
  for (const name of ["srcset", "sizes", "loading"]) copy.removeAttribute(name);
  const src = el.currentSrc || el.src;
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  if (visible && src && el.complete && el.naturalWidth > 0)
    capture.images.push({ copy, src, ...size });
  else emptyImage(copy, size.width, size.height);
}

/** Off screen or unavailable: nothing to show, but the same space taken. */
function emptyImage(copy: Element, width: number, height: number): void {
  copy.setAttribute("src", TRANSPARENT_PIXEL);
  copy.removeAttribute("alt");
  addStyle(copy, [`width:${width}px`, `height:${height}px`]);
}

/** Backgrounds, masks and icons in url()s, on visible elements and their ::before/::after. */
function noteUrls(el: Element, style: CSSStyleDeclaration, copy: Element, capture: Capture): void {
  for (const pseudo of PSEUDOS) {
    const computed = pseudo ? getComputedStyle(el, pseudo) : style;
    if (pseudo && (computed.content === "none" || computed.content === "normal")) continue;
    const properties = pseudo ? [...URL_PROPERTIES, "content"] : URL_PROPERTIES;
    for (const property of properties) {
      const value = computed.getPropertyValue(property);
      if (!value.includes("url(")) continue;
      let id = copy.getAttribute(SHOT_ATTRIBUTE);
      if (!id) {
        id = String(capture.ids++);
        copy.setAttribute(SHOT_ATTRIBUTE, id);
      }
      capture.overrides.push({ id, pseudo, property, value });
    }
  }
}

/* ---------- inlining, drawing, saving ---------- */

async function inlineImages(capture: Capture, inline: Inliner): Promise<void> {
  await Promise.all(
    capture.images.map(async ({ copy, src, width, height }) => {
      const data = await inline(src);
      if (data) copy.setAttribute("src", data);
      else emptyImage(copy, width, height);
    }),
  );
}

async function overrideCss(capture: Capture, inline: Inliner): Promise<string> {
  const urls = [...new Set(capture.overrides.flatMap(({ value }) => cssUrls(value)))];
  const copies = new Map(await Promise.all(urls.map(async (url) => [url, await inline(url)] as const)));
  return capture.overrides
    .map(({ id, pseudo, property, value }) => {
      const inlined = replaceCssUrls(value, (url) => copies.get(url) ?? null);
      return `[${SHOT_ATTRIBUTE}="${id}"]${pseudo}{${property}:${inlined}!important}`;
    })
    .join("\n");
}

function addHead(root: Element, css: string, doc: Document): void {
  const head =
    Array.from(root.children).find((child) => child.localName === "head") ??
    root.insertBefore(doc.createElementNS(HTML_NS, "head"), root.firstChild);
  const style = doc.createElementNS(HTML_NS, "style");
  style.textContent = xmlSafeText(css);
  head.appendChild(style);
}

/** The whole page in a <foreignObject>, with the viewBox cropping it to what's on screen. */
function svgOf(root: Element, view: View): string {
  const html = new XMLSerializer().serializeToString(root);
  const box = `${view.x} ${view.y} ${view.width} ${view.height}`;
  return `<svg xmlns="${SVG_NS}" width="${view.width}" height="${view.height}" viewBox="${box}"><foreignObject x="0" y="0" width="${view.pageWidth}" height="${view.pageHeight}">${html}</foreignObject></svg>`;
}

async function draw(svg: string, view: View, scale: number, background: string): Promise<HTMLCanvasElement> {
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  try {
    await picture.decode();
  } catch {
    throw new Error("This page couldn't be drawn as a picture.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(view.width * scale);
  canvas.height = Math.round(view.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't draw screenshots.");
  // Safari can draw before the pictures inside are decoded; a second pass a moment later has them.
  for (let pass = 0; pass < 2; pass += 1) {
    if (pass > 0) await new Promise((resolve) => setTimeout(resolve, 50));
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("The screenshot couldn't be saved."))),
        type,
        quality,
      );
    } catch {
      // The browser marked the picture as unreadable (older Safari does this for SVG drawings).
      reject(new Error("This browser doesn't allow screenshots of this page."));
    }
  });
}

async function encode(canvas: HTMLCanvasElement, maxBytes: number): Promise<File> {
  for (const { type, extension, quality } of ENCODINGS) {
    const blob = await toBlob(canvas, type, quality);
    if (blob.size <= maxBytes) return new File([blob], screenshotFileName(new Date(), extension), { type });
  }
  if (canvas.width / 2 < MIN_WIDTH) throw new Error("The screenshot is too large to send.");
  const half = document.createElement("canvas");
  half.width = Math.round(canvas.width / 2);
  half.height = Math.round(canvas.height / 2);
  half.getContext("2d")?.drawImage(canvas, 0, 0, half.width, half.height);
  return encode(half, maxBytes);
}
