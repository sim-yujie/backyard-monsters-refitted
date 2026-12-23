/**
 * Line icons for the yard's round buttons (#171) and the Housing panel
 * (#170): a 24-unit grid, stroked in the button's own colour, drawn as SVG
 * elements rather than fetched, so they cannot arrive late and they follow
 * `currentColor`.
 *
 * Each icon is a list of shapes; a string is a path's `d`.
 */

type Shape = string | { readonly rect: readonly [number, number, number, number]; readonly rx?: number } | {
  readonly circle: readonly [number, number, number];
};

const ICONS = {
  build: ["M14.5 5.5l4 4", "M3.5 20.5l9.2-9.2", "M11 6.5l3.5-3.5 6.5 6.5-3.5 3.5z"],
  layout: [
    { rect: [3.5, 3.5, 7, 7], rx: 1.5 },
    { rect: [13.5, 3.5, 7, 7], rx: 1.5 },
    { rect: [3.5, 13.5, 7, 7], rx: 1.5 },
    { rect: [13.5, 13.5, 7, 7], rx: 1.5 },
  ],
  map: ["M9 4L3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z", "M9 4v14", "M15 6v14"],
  home: ["M3.5 11.5L12 4.5l8.5 7", "M6 10v10h12V10", "M10 20v-5.5h4V20"],
  yards: ["M5 21V4", "M5 4.5h12l-2.5 4 2.5 4H5"],
  attack: [
    "M14.5 17.5L3 6V3h3l11.5 11.5",
    "M13 19l6-6",
    "M16 16l4 4",
    "M19 21l2-2",
    "M14.5 6.5L18 3h3v3l-3.5 3.5",
    "M5 14l4 4",
    "M7 17l-3 3",
    "M3 19l2 2",
  ],
  close: ["M6 6l12 12", "M18 6L6 18"],
  eye: ["M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z", { circle: [12, 12, 2.5] }],
  eyeOff: ["M3 3l18 18", "M10 6.2c.6-.1 1.3-.2 2-.2 6.5 0 10 6 10 6a16 16 0 0 1-3 3.3", "M6 7.8A17 17 0 0 0 2 12s3.5 6 10 6c1.7 0 3.2-.4 4.5-1"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  /** The yard's view buttons (`ui/yard/ViewButtons.ts`). */
  zoomIn: [{ circle: [10, 10, 6.5] }, "M15 15l5.5 5.5", "M7 10h6", "M10 7v6"],
  zoomOut: [{ circle: [10, 10, 6.5] }, "M15 15l5.5 5.5", "M7 10h6"],
  sound: ["M4 9h4l5-4v14l-5-4H4z", "M16 8.5a5 5 0 0 1 0 7", "M18.5 6a8.5 8.5 0 0 1 0 12"],
  soundOff: ["M4 9h4l5-4v14l-5-4H4z", "M16 9l5 6", "M21 9l-5 6"],
  fullscreen: ["M4 9V4h5", "M15 4h5v5", "M20 15v5h-5", "M9 20H4v-5"],
  fullscreenOff: ["M9 4v5H4", "M20 9h-5V4", "M15 20v-5h5", "M4 15h5v5"],
  warning: ["M12 4l9 16H3z", "M12 10v4.5", "M12 17.5h.01"],
  drop: ["M12 3c-4 0-7 6-7 11a7 7 0 0 0 14 0c0-5-3-11-7-11z"],
  paw: [
    { circle: [6.5, 10, 2] },
    { circle: [12, 6.5, 2] },
    { circle: [17.5, 10, 2] },
    "M7.5 17.5c0-3 2-5.5 4.5-5.5s4.5 2.5 4.5 5.5c0 2-2 2.5-4.5 2.5s-4.5-.5-4.5-2.5z",
  ],
  more: [{ circle: [5, 12, 1.2] }, { circle: [12, 12, 1.2] }, { circle: [19, 12, 1.2] }],
  back: ["M15 5l-7 7 7 7"],
  // An arrow coming down into a tray: Collect all (#198, the owner's pick).
  collect: ["M12 3.5v11", "M7.5 10.5l4.5 4.5 4.5-4.5", "M3.5 14.5v3.5a2.5 2.5 0 0 0 2.5 2.5h12a2.5 2.5 0 0 0 2.5-2.5v-3.5"],
  // A crate: the outpost Starter Kits (#188).
  kits: ["M3.5 8L12 4l8.5 4v8.5L12 20.5l-8.5-4z", "M3.5 8l8.5 4 8.5-4", "M12 12v8.5", "M7.8 6l8.4 4"],
  // An envelope: the mailbox (#193).
  mail: [{ rect: [3.5, 5.5, 17, 13], rx: 2 }, "M4 7l8 6 8-6"],
  // A bell: the notification list (#257).
  bell: ["M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z", "M10 20.5a2 2 0 0 0 4 0", "M12 3.5V5"],
  // A shield: the Defences screen, the attacks on the yard (#363).
  shield: ["M12 3.5l7.5 3v5.5c0 4.4-3.1 7.6-7.5 9-4.4-1.4-7.5-4.6-7.5-9V6.5z", "M9 12l2.2 2.2L15.5 10"],
  // A lightning bolt: a shop boost in battle (beta.4).
  boost: ["M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z"],
  // Three bars: the phone's menu of the yard's other buttons (#381).
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  // Two heads: the phone's Friends button (#381).
  friends: [
    { circle: [9, 8, 3.2] },
    "M3.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5",
    { circle: [16.5, 9, 2.6] },
    "M15.5 14.2c2.6-.2 4.6 1.3 5 4.3",
  ],
  // A music note, and struck through: the music slider's mute (owner, 4 Nov 2026).
  note: ["M9 17.5V5.5l10-2v12", { circle: [6.5, 17.5, 2.5] }, { circle: [16.5, 15.5, 2.5] }],
  noteOff: ["M9 17.5V5.5l10-2v12", { circle: [6.5, 17.5, 2.5] }, { circle: [16.5, 15.5, 2.5] }, "M3.5 3.5l17 17"],
  // A bang, and struck through: the sound effects slider's mute.
  burst: ["M12 3l1.9 4.6 4.6-1.9-1.9 4.6L21 12l-4.4 1.7 1.9 4.6-4.6-1.9L12 21l-1.9-4.6-4.6 1.9 1.9-4.6L3 12l4.4-1.7-1.9-4.6 4.6 1.9z"],
  burstOff: [
    "M12 3l1.9 4.6 4.6-1.9-1.9 4.6L21 12l-4.4 1.7 1.9 4.6-4.6-1.9L12 21l-1.9-4.6-4.6 1.9 1.9-4.6L3 12l4.4-1.7-1.9-4.6 4.6 1.9z",
    "M3.5 3.5l17 17",
  ],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;

const NS = "http://www.w3.org/2000/svg";

/** A decorative line icon, `size` px square, in the colour of its parent. */
export const icon = (name: IconName, size: number, className?: string): SVGSVGElement => {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const shape of ICONS[name] as readonly Shape[]) {
    if (typeof shape === "string") {
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", shape);
      svg.append(path);
    } else if ("rect" in shape) {
      const [x, y, width, height] = shape.rect;
      const rect = document.createElementNS(NS, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(width));
      rect.setAttribute("height", String(height));
      if (shape.rx !== undefined) rect.setAttribute("rx", String(shape.rx));
      svg.append(rect);
    } else {
      const [cx, cy, r] = shape.circle;
      const circle = document.createElementNS(NS, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", String(r));
      svg.append(circle);
    }
  }
  return svg;
};
