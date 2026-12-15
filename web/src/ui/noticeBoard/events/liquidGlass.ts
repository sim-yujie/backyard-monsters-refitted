/**
 * Apple-style "Liquid Glass" for the event cards' glass panel (owner, 16 Dec
 * 2026: "apple's liquid glass ... but C").
 *
 * What the web recreations of Apple's material do (kube.io "Liquid Glass in
 * the browser", dev.to "Liquid glass on the web: 6 ways"), and what we use:
 *
 * - **Refraction at the rim**: the backdrop is bent by an SVG
 *   `feDisplacementMap` whose map is drawn from a convex "squircle" bezel
 *   (height y = ⁴√(1 − (1 − x)⁴)): flat in the middle, so the picture shows
 *   through clearly, and bending more and more toward the rounded edge, as a
 *   thick glass lens does.
 * - **Chromatic edge**: the red, green and blue channels are bent by slightly
 *   different amounts, a thin colour fringe at the rim.
 * - **Very light blur and a saturation boost**, never the milky frost of
 *   plain glassmorphism.
 * - The specular rim, inner shadow and glare are CSS (`posters.css`), so
 *   every browser gets them.
 *
 * SVG filters inside `backdrop-filter` work only in Chromium (Chrome, Edge,
 * Android, the Electron shell); Safari and Firefox parse `url()` there but
 * draw nothing, so `@supports` cannot tell. Only Chromium gets the refracting
 * filter ({@link refractionWorks}); the others keep the CSS glass (light blur,
 * saturation, rim, glare). The map must match the panel's size, so each size
 * gets its own filter (a few at most: the panels share sizes), redrawn when a
 * panel's size changes.
 */

/** How far in from the edge the glass bends, px. */
export const BEZEL = 28;
/** The panel's corner radius, px (posters.css `.nb-glass__panel`). */
export const RADIUS = 18;
/** The biggest shift at the rim, px. */
export const MAX_SHIFT = 40;

/** The squircle bezel's height at `t` (0 at the edge, 1 where the flat middle starts). */
export const bezelHeight = (t: number): number => Math.pow(1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4), 1 / 4);

/** How much the glass bends the view at `t`: the bezel's slope, 1 at the rim, 0 in the flat middle. */
export const bendAt = (t: number): number => {
  if (t >= 1) return 0;
  const d = 0.001;
  const slope = (bezelHeight(t + d) - bezelHeight(Math.max(0, t - d))) / (t - d < 0 ? t + d : 2 * d);
  // The slope runs to infinity at the very rim: soften it to 0..1.
  return Math.min(1, slope / 2);
};

/** Signed distance from (x, y) to a rounded rectangle w × h with corner radius r: negative inside. */
export const roundedRectDistance = (x: number, y: number, w: number, h: number, r: number): number => {
  const qx = Math.abs(x - w / 2) - (w / 2 - r);
  const qy = Math.abs(y - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

/**
 * The displacement map for a panel w × h: red = sideways shift, green =
 * up/down shift, 128 = none. Each pixel in the bezel looks a little further
 * in toward the middle (the convex rim gathers the picture behind it).
 */
export const displacementPixels = (w: number, h: number, r = RADIUS, bezel = BEZEL): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;
      const inside = -roundedRectDistance(px, py, w, h, r);
      let dx = 0;
      let dy = 0;
      if (inside > 0 && inside < bezel) {
        // The inward normal: down the distance field's slope.
        const gx = roundedRectDistance(px - 1, py, w, h, r) - roundedRectDistance(px + 1, py, w, h, r);
        const gy = roundedRectDistance(px, py - 1, w, h, r) - roundedRectDistance(px, py + 1, w, h, r);
        const length = Math.hypot(gx, gy) || 1;
        const bend = bendAt(inside / bezel);
        dx = (gx / length) * bend;
        dy = (gy / length) * bend;
      }
      data[i] = 128 + dx * 127;
      data[i + 1] = 128 + dy * 127;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return data;
};

/** True where an SVG filter inside `backdrop-filter` is drawn: Chromium only. */
export const refractionWorks = (): boolean => {
  if (typeof navigator === "undefined" || typeof document === "undefined") return false;
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands;
  return Array.isArray(brands) && brands.some((one) => /Chromium/i.test(one.brand));
};

const SVG = "http://www.w3.org/2000/svg";
const filters = new Map<string, string>();
let defs: SVGSVGElement | null = null;

const defsElement = (): SVGSVGElement => {
  if (defs?.isConnected) return defs;
  defs = document.createElementNS(SVG, "svg");
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.style.position = "absolute";
  defs.style.pointerEvents = "none";
  defs.setAttribute("color-interpolation-filters", "sRGB");
  document.body.append(defs);
  return defs;
};

const svgNode = (name: string, attrs: Record<string, string | number>): SVGElement => {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};

/** The map as a PNG data URL, or null without a canvas (tests). */
const mapUrl = (w: number, h: number): string | null => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext?.("2d");
  if (!context) return null;
  const image = context.createImageData(w, h);
  image.data.set(displacementPixels(w, h));
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
};

/** The filter for a panel w × h (made once per size): its id, or null. */
const filterFor = (w: number, h: number): string | null => {
  const key = `${w}x${h}`;
  const known = filters.get(key);
  if (known) return known;
  const url = mapUrl(w, h);
  if (!url) return null;
  const id = `nb-liquid-${key}`;
  const filter = svgNode("filter", { id, x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse" });
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.append(
    svgNode("feImage", { href: url, x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "map" }),
    // A slightly different bend per colour: a thin fringe at the rim.
    svgNode("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: MAX_SHIFT, xChannelSelector: "R", yChannelSelector: "G", result: "r" }),
    svgNode("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: MAX_SHIFT * 0.94, xChannelSelector: "R", yChannelSelector: "G", result: "g" }),
    svgNode("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: MAX_SHIFT * 0.88, xChannelSelector: "R", yChannelSelector: "G", result: "b" }),
    svgNode("feColorMatrix", { in: "r", type: "matrix", values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "rr" }),
    svgNode("feColorMatrix", { in: "g", type: "matrix", values: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "gg" }),
    svgNode("feColorMatrix", { in: "b", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", result: "bb" }),
    svgNode("feComposite", { in: "rr", in2: "gg", operator: "arithmetic", k1: 0, k2: 1, k3: 1, k4: 0, result: "rg" }),
    svgNode("feComposite", { in: "rg", in2: "bb", operator: "arithmetic", k1: 0, k2: 1, k3: 1, k4: 0, result: "rgb" }),
    // A whisper of blur and more colour: clear glass, not frost.
    svgNode("feGaussianBlur", { in: "rgb", stdDeviation: 1.2, result: "soft" }),
    svgNode("feColorMatrix", { in: "soft", type: "saturate", values: 1.5 }),
  );
  // A long session sees a handful of sizes; keep the list short all the same.
  if (filters.size >= 40) {
    const [oldKey, oldId] = filters.entries().next().value as [string, string];
    filters.delete(oldKey);
    defsElement().querySelector(`#${CSS.escape(oldId)}`)?.remove();
  }
  defsElement().append(filter);
  filters.set(key, id);
  return id;
};

let watcher: ResizeObserver | null = null;

const fit = (panel: HTMLElement): void => {
  const w = Math.round(panel.offsetWidth);
  const h = Math.round(panel.offsetHeight);
  if (w < 2 * BEZEL || h < 2 * BEZEL) return;
  const id = filterFor(w, h);
  if (!id) return;
  panel.style.setProperty("backdrop-filter", `url(#${id})`);
  panel.style.setProperty("-webkit-backdrop-filter", `url(#${id})`);
  panel.classList.add("nb-glass__panel--refract");
};

/** Gives a glass panel its refraction (Chromium), following its size. Elsewhere it keeps the CSS glass. */
export const liquidGlass = (panel: HTMLElement): void => {
  if (!refractionWorks() || typeof ResizeObserver === "undefined") return;
  watcher ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      const target = entry.target as HTMLElement;
      if (!target.isConnected) watcher?.unobserve(target);
      else fit(target);
    }
  });
  watcher.observe(panel);
};
