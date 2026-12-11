/**
 * SVG written by a model, made safe to show and to download (browser only:
 * DOMParser and XMLSerializer).
 *
 * Nothing of the model's markup is kept as written. It is parsed in an inert
 * document (no script runs there, nothing loads), then a NEW SVG document is
 * built from an allowlist: drawing, text, gradient, marker, filter and
 * animation elements, presentation and geometry attributes. Everything else
 * goes, notably <script>, <foreignObject>, <iframe>, <object>, <embed>,
 * <image>, <a>, every on… attribute, links other than "#id", and CSS that
 * could load or run anything (@import, @font-face, url() other than #id,
 * image-set, expression, javascript:, behaviors). <style> and CSS / SMIL
 * animations stay. The result is serialized as XML: shown through an <img>
 * (components/assistant/SvgFigure.tsx), where an SVG can neither run a script
 * nor load a resource, and the same markup is what "Télécharger .svg" saves.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Larger than any schema a model should write (~3 KB asked); beyond this, nothing is drawn. */
const MAX_SOURCE_CHARS = 400_000;
const MAX_ELEMENTS = 5_000;
const MAX_USES = 300;

const ANIMATION_ELEMENTS = new Set(["animate", "animateTransform", "animateMotion", "set"]);

const ELEMENTS = new Set([
  "svg", "g", "defs", "symbol", "use", "title", "desc", "style", "switch",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "textPath",
  "marker", "linearGradient", "radialGradient", "stop", "pattern", "clipPath", "mask",
  "filter", "feGaussianBlur", "feOffset", "feBlend", "feColorMatrix", "feComposite", "feFlood", "feMerge", "feMergeNode", "feDropShadow", "feMorphology",
  "mpath",
  ...ANIMATION_ELEMENTS,
]);

/** Elements whose text is kept (everywhere else, text nodes are only layout whitespace). */
const TEXT_ELEMENTS = new Set(["text", "tspan", "textPath", "title", "desc", "style"]);

/** Inside these, a <use> could multiply what it points to: none is kept there. */
const NO_USE_INSIDE = new Set(["defs", "symbol", "pattern", "marker", "mask", "clipPath"]);

const ATTRIBUTES = new Set([
  "id", "class", "style", "viewBox", "preserveAspectRatio", "width", "height",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr", "d", "points", "pathLength", "transform",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "opacity", "color", "display", "visibility", "overflow",
  "vector-effect", "paint-order", "shape-rendering", "text-rendering", "mix-blend-mode", "isolation",
  "font-family", "font-size", "font-weight", "font-style", "font-variant", "text-anchor", "dominant-baseline",
  "alignment-baseline", "baseline-shift", "letter-spacing", "word-spacing", "text-decoration", "writing-mode", "direction",
  "dx", "dy", "rotate", "textLength", "lengthAdjust", "startOffset", "method", "spacing", "side", "path",
  "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
  "gradientUnits", "gradientTransform", "spreadMethod", "offset", "stop-color", "stop-opacity",
  "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits",
  "clip-path", "clip-rule", "mask", "filter", "filterUnits", "primitiveUnits", "stdDeviation", "in", "in2", "result",
  "mode", "values", "type", "operator", "k1", "k2", "k3", "k4", "flood-color", "flood-opacity", "radius",
  "role", "aria-label", "aria-labelledby", "aria-describedby", "aria-hidden", "focusable", "lang", "tabindex",
  "attributeName", "attributeType", "from", "to", "by", "keyTimes", "keySplines", "keyPoints", "calcMode",
  "dur", "begin", "end", "repeatCount", "repeatDur", "additive", "accumulate", "restart", "min", "max",
]);

/** What an animation may change: geometry, paint and visibility; never a link. */
const ANIMATABLE = new Set([
  "opacity", "fill", "stroke", "stroke-width", "stroke-dashoffset", "stroke-dasharray", "stroke-opacity", "fill-opacity",
  "transform", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "d", "points",
  "offset", "stop-color", "stop-opacity", "visibility", "display", "font-size", "letter-spacing", "startOffset",
  "stdDeviation", "dx", "dy", "rotate", "color", "flood-color", "flood-opacity", "patternTransform", "gradientTransform",
]);

const FRAGMENT = /^#[A-Za-z_][\w.:-]*$/;

/** A url() that points anywhere but inside this SVG. */
const FOREIGN_URL = /url\(\s*['"]?\s*(?!#)/i;
const DANGEROUS_VALUE = /javascript\s*:|data\s*:|expression\s*\(|-moz-binding|behavior\s*:|<|>/i;

/** CSS of a <style> element or a style attribute, with nothing that could load or run anything. */
export function sanitizeSvgCss(css: string): string {
  let out = css
    .replace(/\\/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/@font-face\s*\{[^}]*\}/gi, "")
    .replace(/@namespace[^;]*;?/gi, "")
    .replace(/(?:-webkit-)?image-set\([^)]*\)/gi, "none")
    .replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (_match, _quote: string, target: string) => (FRAGMENT.test(target.trim()) ? `url(${target.trim()})` : "none"))
    .replace(/expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:/gi, "");
  // Whatever slipped past the rewrites above (an unbalanced url( for one) drops the whole block.
  if (FOREIGN_URL.test(out) || /@import|javascript:|<\//i.test(out)) out = "";
  return out.trim();
}

function safeAttributeValue(name: string, value: string): string | null {
  if (value.length > 20_000) return null;
  if (name === "style") {
    const css = sanitizeSvgCss(value);
    return css || null;
  }
  if (name === "href") return FRAGMENT.test(value.trim()) ? value.trim() : null;
  if (FOREIGN_URL.test(value) || DANGEROUS_VALUE.test(value)) return null;
  return value;
}

export interface SanitizedSvg {
  /** Standalone SVG markup (xmlns, numeric size), safe to show in an <img> and to save. */
  markup: string;
  /** The <title>, or "" when the model wrote none. */
  title: string;
  /** Intrinsic size (from the viewBox): the figure's aspect ratio. */
  width: number;
  height: number;
  /** CSS or SMIL animation kept (false once reduceMotion removed it). */
  animated: boolean;
}

function parseViewBox(value: string | null): [number, number, number, number] | null {
  if (!value) return null;
  const parts = value.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) return null;
  return parts as [number, number, number, number];
}

function numericLength(value: string | null): number | null {
  if (!value) return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/i.exec(value);
  return match ? Number(match[1]) : null;
}

/**
 * The model's SVG, rebuilt from the allowlist. null when there is no <svg>,
 * when it is too large or too complex to draw safely. With `reduceMotion`,
 * every animation is removed (the student asked their system for less motion).
 */
export function sanitizeSvg(source: string, options: { reduceMotion?: boolean } = {}): SanitizedSvg | null {
  if (typeof window === "undefined" || typeof DOMParser === "undefined" || !source || source.length > MAX_SOURCE_CHARS) return null;
  // The HTML parser is forgiving with a model's slips (a stray "&", an unquoted value) and still yields SVG elements; it runs nothing.
  const parsed = new DOMParser().parseFromString(`<!DOCTYPE html><body>${source}</body>`, "text/html");
  const root = parsed.querySelector("svg");
  if (!root) return null;

  const doc = document.implementation.createDocument(SVG_NS, "svg", null);
  const out = doc.documentElement;
  let elements = 0;
  let uses = 0;
  let animated = false;
  let overflow = false;

  const copyAttributes = (from: Element, to: Element, tag: string) => {
    for (const attribute of Array.from(from.attributes)) {
      const name = attribute.name === "xlink:href" ? "href" : attribute.name;
      if (name !== "href" && !ATTRIBUTES.has(name)) continue;
      if (name === "attributeName" && !ANIMATABLE.has(attribute.value.trim())) return false;
      const value = safeAttributeValue(name, attribute.value);
      if (value === null) {
        // A link that is not "#id" makes <use> / <mpath> / <textPath> useless: drop the element.
        if (name === "href" && (tag === "use" || tag === "mpath")) return false;
        continue;
      }
      if (name === "href") to.setAttributeNS(XLINK_NS, "xlink:href", value);
      else to.setAttribute(name, value);
    }
    return true;
  };

  const copyChildren = (from: Element, to: Element, ancestors: string[]) => {
    for (const child of Array.from(from.childNodes)) {
      if (overflow) return;
      if (child.nodeType === 3 || child.nodeType === 4) {
        const tag = to.localName;
        if (!TEXT_ELEMENTS.has(tag)) continue;
        const text = child.textContent ?? "";
        to.appendChild(doc.createTextNode(tag === "style" ? sanitizeSvgCss(text) : text));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const element = child as Element;
      const tag = element.localName;
      if (!ELEMENTS.has(tag) || element.namespaceURI !== SVG_NS) continue;
      if (ANIMATION_ELEMENTS.has(tag) && options.reduceMotion) continue;
      if (tag === "use" && (ancestors.some((a) => NO_USE_INSIDE.has(a)) || ++uses > MAX_USES)) continue;
      if (++elements > MAX_ELEMENTS) {
        overflow = true;
        return;
      }
      const copy = doc.createElementNS(SVG_NS, tag);
      if (!copyAttributes(element, copy, tag)) continue;
      if (ANIMATION_ELEMENTS.has(tag)) animated = true;
      copyChildren(element, copy, [...ancestors, tag]);
      to.appendChild(copy);
    }
  };

  copyAttributes(root, out, "svg");
  copyChildren(root, out, ["svg"]);
  if (overflow) return null;

  // A fixed intrinsic size from the viewBox: the figure keeps its proportions at any width.
  let viewBox = parseViewBox(out.getAttribute("viewBox"));
  const declaredWidth = numericLength(root.getAttribute("width"));
  const declaredHeight = numericLength(root.getAttribute("height"));
  if (!viewBox && declaredWidth && declaredHeight) {
    viewBox = [0, 0, declaredWidth, declaredHeight];
    out.setAttribute("viewBox", `0 0 ${declaredWidth} ${declaredHeight}`);
  }
  const width = viewBox ? viewBox[2] : declaredWidth ?? 640;
  const height = viewBox ? viewBox[3] : declaredHeight ?? 360;
  out.setAttribute("width", String(Math.round(width * 100) / 100));
  out.setAttribute("height", String(Math.round(height * 100) / 100));

  const css = Array.from(out.getElementsByTagNameNS(SVG_NS, "style"))
    .map((style) => style.textContent ?? "")
    .join("\n");
  if (/@keyframes|animation\s*:|animation-name\s*:/i.test(css) || /animation/i.test(Array.from(out.querySelectorAll("[style]")).map((e) => e.getAttribute("style")).join(" "))) {
    animated = animated || !options.reduceMotion;
  }
  if (options.reduceMotion) {
    const still = doc.createElementNS(SVG_NS, "style");
    still.textContent = "*{animation:none!important;transition:none!important}";
    out.appendChild(still);
    animated = false;
  }

  const titleElement = out.getElementsByTagNameNS(SVG_NS, "title")[0];
  const title = (titleElement?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const markup = new XMLSerializer().serializeToString(doc);
  return { markup, title, width, height, animated };
}
