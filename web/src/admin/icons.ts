import { svg } from "./dom";

/**
 * The dashboard's few line icons (24-unit grid, 2-unit stroke, drawn in the
 * text colour). A state is never told by colour alone: each status colour
 * comes with one of these and a word.
 */

const PATHS = {
  ok: ["M20 6 9 17l-5-5"],
  warn: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"],
  bad: ["M12 8v5", "M12 16h.01", "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"],
  refresh: ["M21 12a9 9 0 1 1-2.6-6.4L21 8", "M21 3v5h-5"],
  chevron: ["m9 6 6 6-6 6"],
  back: ["m15 6-6 6 6 6"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  mask: ["M3 7c3-2 15-2 18 0 0 6-3 10-6 10-1.5 0-2-2-3-2s-1.5 2-3 2c-3 0-6-4-6-10Z", "M7.5 11h3", "M13.5 11h3"],
  image: ["M3 5h18v14H3z", "m3 16 5-5 4 4 3-3 6 6", "M15 9h.01"],
  down: ["m6 9 6 6 6-6"],
  sun: [
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
    "M12 2v2",
    "M12 20v2",
    "m4.9 4.9 1.4 1.4",
    "m17.7 17.7 1.4 1.4",
    "M2 12h2",
    "M20 12h2",
    "m4.9 19.1 1.4-1.4",
    "m17.7 6.3 1.4-1.4",
  ],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"],
  auto: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 3v18"],
  flag: ["M5 21V4", "M5 4h11l-2 4 2 4H5"],
  chat: ["M21 12a8 8 0 0 1-11.8 7L4 20.5l1.5-4.6A8 8 0 1 1 21 12Z"],
  gift: ["M3 8h18v4H3z", "M5 12v9h14v-9", "M12 8v13", "M12 8S10.5 3 8 3.5 7 8 12 8Z", "M12 8s1.5-5 4-4.5S17 8 12 8Z"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 7v5l3 2"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  history: ["M3 12a9 9 0 1 0 2.6-6.4L3 8", "M3 3v5h5", "M12 8v4l3 2"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  /** The six pages' icons (Codex astra's mock-up, 8 Nov 2026). */
  home: ["M3 10 12 3l9 7", "M5 9v12h5v-7h4v7h5V9"],
  shield: ["M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z", "m9 12 2 2 4-4"],
  support: ["M4 13v-1a8 8 0 0 1 16 0v1", "M4 12H2v7h4v-7z", "M20 12h2v7h-4v-7z", "M18 19c0 2-3 2-6 2"],
  announce: ["M4 10h4l11-5v14L8 14H4z", "m8 14 2 6H6l-2-6", "M21 9v6"],
  chart: ["M4 3v18h17", "M8 17v-5", "M13 17V7", "M18 17V4"],
  server: ["M4 4h16v6H4z", "M4 14h16v6H4z", "M7 7h.01", "M7 17h.01", "M16 7h1", "M16 17h1"],
  arrow: ["M5 12h14", "m14 7 5 5-5 5"],
  search: ["m20 20-5-5", "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0"],
  /** An attack made (out, up-right) and an attack received (in, down-left). */
  out: ["M7 17 17 7", "M8 7h9v9"],
  in: ["M17 7 7 17", "M16 17H7V8"],
  /** The Events page (owner, 30 Nov 2026: mock-up A, the Agenda). */
  calendar: ["M4 6h16v15H4z", "M4 10h16", "M8 3v5", "M16 3v5"],
  lock: ["M6 11h12v10H6z", "M8 11V7a4 4 0 0 1 8 0v4", "M12 15v2"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  edit: ["M4 20h4L19 9l-4-4L4 16z", "m13 7 4 4"],
  up: ["m6 15 6-6 6 6"],
  waves: ["M3 8c3-3 6 3 9 0s6 3 9 0", "M3 13c3-3 6 3 9 0s6 3 9 0", "M3 18c3-3 6 3 9 0s6 3 9 0"],
  trophy: ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 6H4v1a3 3 0 0 0 4 3", "M16 6h4v1a3 3 0 0 1-4 3", "M12 13v4", "M8 21h8", "M9 17h6v4H9z"],
  bolt: ["M13 2 4 14h7l-1 8 9-12h-7z"],
  target: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 12h.01"],
  snow: ["M12 2v20", "M4 7l16 10", "M20 7 4 17", "m9 4 3 2 3-2", "m9 20 3-2 3 2"],
  repeat: ["M17 2l4 4-4 4", "M3 11V9a3 3 0 0 1 3-3h15", "M7 22l-4-4 4-4", "M21 13v2a3 3 0 0 1-3 3H3"],
  skip: ["M5 5l10 7-10 7z", "M19 5v14"],
  swap: ["M7 4 3 8l4 4", "M3 8h14", "M17 20l4-4-4-4", "M21 16H7"],
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName, size = 20): SVGSVGElement => {
  const root = svg("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: `icon icon-${name}`,
  });
  for (const d of PATHS[name]) root.append(svg("path", { d }));
  return root;
};
