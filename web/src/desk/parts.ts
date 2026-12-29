import { ApiError } from "@/api/http";
import { artUrl } from "@/artUrl";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { append, h, svg, type Child } from "../admin/dom";
import { dateOnly, dateTime } from "../admin/format";

/** The new dashboard's small parts: text goes in as text, never as HTML (`admin/dom.ts`). */

const PATHS = {
  ok: ["M20 6 9 17l-5-5"],
  warn: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"],
  chev: ["m9 6 6 6-6 6"],
  back: ["m15 6-6 6 6 6"],
  search: ["m20 20-5-5", "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0"],
  now: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 7v5l3 2"],
  cases: ["M4 5h16v11h-5l-3 4-3-4H4z"],
  players: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M4 21c0-4 4-6 8-6s8 2 8 6"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  out: ["M7 17 17 7", "M8 7h9v9"],
  in: ["M17 7 7 17", "M16 17H7V8"],
  lock: ["M6 11h12v10H6z", "M8 11V7a4 4 0 0 1 8 0v4"],
  ask: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7", "M12 16.5h.01"],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 2v2", "M12 20v2", "M2 12h2", "M20 12h2", "m5 5 1.4 1.4", "m17.6 17.6 1.4 1.4", "m5 19 1.4-1.4", "m17.6 6.4 1.4-1.4"],
  photo: ["M3 5h18v14H3z", "m3 16 5-5 4 4 3-3 6 6"],
  idea: ["M9 18h6", "M10 21h4", "M12 3a6 6 0 0 0-3.5 10.9c.6.5.9 1.2.9 2.1h5.2c0-.9.3-1.6.9-2.1A6 6 0 0 0 12 3Z"],
  arrow: ["M5 12h14", "m14 7 5 5-5 5"],
} as const;
export type IconName = keyof typeof PATHS;

export const ic = (name: IconName, size = 18): SVGSVGElement => {
  const root = svg("svg", {
    class: "ic",
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  for (const d of PATHS[name]) root.append(svg("path", { d }));
  return root;
};

export interface ButtonOptions {
  /** `primary`, `danger`, `plain`, `small`... */
  readonly look?: string;
  readonly icon?: IconName;
  /** Keeps the focus on it when its part of the page is drawn again. */
  readonly key?: string;
  readonly off?: boolean;
  readonly submit?: boolean;
  readonly attrs?: Record<string, string>;
}

export const btn = (label: Child, onClick: (() => void) | null, options: ButtonOptions = {}): HTMLButtonElement =>
  h(
    "button",
    {
      class: `btn ${options.look ?? ""}`.trim(),
      attrs: {
        type: options.submit ? "submit" : "button",
        ...(options.key ? { "data-key": options.key } : {}),
        ...(options.off ? { disabled: "" } : {}),
        ...options.attrs,
      },
      ...(onClick ? { onClick } : {}),
    },
    options.icon ? ic(options.icon, 16) : null,
    h("span", {}, label),
  );

export const linkBtn = (label: Child, onClick: () => void, key?: string): HTMLButtonElement =>
  h("button", { class: "link", attrs: { type: "button", ...(key ? { "data-key": key } : {}) }, onClick }, label);

export const link = (href: string, ...children: Child[]): HTMLAnchorElement => h("a", { attrs: { href, "data-key": href } }, ...children);

export const quiet = (...children: Child[]): HTMLElement => h("p", { class: "quiet" }, ...children);

export const errorBox = (words: string, again?: () => void): HTMLElement =>
  h("div", { class: "fail", attrs: { role: "alert" } }, ic("warn"), h("p", {}, words), again ? btn("Try again", again, { look: "small" }) : null);

export const doneBox = (...words: Child[]): HTMLElement => h("div", { class: "done-box" }, ic("ok"), h("p", {}, ...words));

export const skeleton = (): HTMLElement =>
  h("div", { class: "sks", attrs: { role: "status" } }, h("span", { class: "sr" }, "Loading"), h("div", { class: "sk" }), h("div", { class: "sk s" }), h("div", { class: "sk" }));

export const critMark = (words = "Critical"): HTMLElement => h("span", { class: "mark crit" }, ic("warn", 14), words);

/** One of the game's own pictures, beside words that say the same. `path` is under `web/public/ui`. */
export const gameIcon = (path: string, look = ""): HTMLImageElement => h("img", { class: `gameicon ${look}`.trim(), attrs: { src: artUrl(`${import.meta.env.BASE_URL}ui/${path}.webp`), alt: "" } });

/** A player's picture as the game shows it. `picture` is undefined until the server has said which one it is. */
export const face = (userid: number, picture: { readonly pic: string | null; readonly photo: number | null } | undefined, look = ""): HTMLElement =>
  picture
    ? showPlayerPicture(h("img", { class: `face ${look}`.trim(), attrs: { alt: "" } }), playerPicture(userid, picture.pic, picture.photo, look ? "full" : "small"))
    : h("span", { class: `face noone ${look}`.trim(), attrs: { "aria-hidden": "true" } }, ic("players"));

/** The server's word for why it refused, or null. */
export const reasonOf = (err: unknown): string | null => {
  if (!(err instanceof ApiError)) return null;
  const reason = (err.body as { reason?: unknown } | null | undefined)?.reason ?? (err.details?.data as { reason?: unknown } | undefined)?.reason;
  return typeof reason === "string" ? reason : null;
};

/** "Today 09:12", "Yesterday 21:47", "28 Dec 21:47", "28 Dec 2025": never goes stale while the page is open the way "5 min ago" does. */
export const when = (iso: string | null | undefined, now = Date.now()): string => {
  if (!iso) return "never";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "–";
  const clock = dateTime(iso).slice(-5);
  const day = (time: number): string => new Date(time).toDateString();
  if (at.toDateString() === day(now)) return `Today ${clock}`;
  if (at.toDateString() === day(now - 86_400_000)) return `Yesterday ${clock}`;
  return Math.abs(now - at.getTime()) < 300 * 86_400_000 ? dateTime(iso) : dateOnly(iso);
};

export const time = (iso: string | null | undefined): HTMLElement => h("time", { attrs: iso ? { datetime: iso, title: dateTime(iso) } : {} }, when(iso));

/** The first line of a player's message as a title. */
export const titleOf = (text: string, most = 80): string => {
  const line = text.trim().split("\n")[0]!.trim();
  if (line.length <= most) return line || "No words";
  const cut = line.slice(0, most);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), most - 20))}…`;
};

const isField = (element: Element | null): element is HTMLElement => element !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName);

let steadying = false;
/**
 * Runs a change to the page without moving what the owner looks at: the field
 * they are in, or else what is in the middle of the screen, stays where it is.
 */
/** A place was just opened: until it has filled in, its top stays the top. */
export const opening = (): void => {
  openedAt = performance.now();
};
const FILLING_MS = 1_500;
let openedAt = -FILLING_MS;
const filling = (): boolean => window.scrollY === 0 && (performance.now() - openedAt < FILLING_MS || document.querySelector("main .sks") !== null);

export const steady = (change: () => void): void => {
  if (steadying) return change();
  const active = document.activeElement;
  if (!isField(active) && filling()) return change();
  const middle = isField(active) ? active : (document.elementFromPoint?.(window.innerWidth / 2, window.innerHeight / 2) ?? null);
  const anchor = middle?.closest("main") ? middle : null;
  const top = anchor?.getBoundingClientRect().top ?? 0;
  const key = anchor?.closest("[data-key]")?.getAttribute("data-key") ?? null;
  const keyedTop = key === null ? 0 : anchor!.closest("[data-key]")!.getBoundingClientRect().top;
  steadying = true;
  try {
    change();
  } finally {
    steadying = false;
  }
  if (!anchor) return;
  let moved = 0;
  if (anchor.isConnected) moved = anchor.getBoundingClientRect().top - top;
  else if (key !== null) {
    const same = document.querySelector(`main [data-key="${CSS.escape(key)}"]`);
    if (same) moved = same.getBoundingClientRect().top - keyedTop;
  }
  if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
};

/**
 * A part of the page drawn from data. It is drawn again only when its data
 * changed, keeps the focus and the opened folds inside it, and never moves
 * what the owner is reading. Text fields never live in one.
 */
export class Region<E extends HTMLElement = HTMLElement> {
  private drawn: string | null = null;

  constructor(readonly element: E) {}

  /** `from`: everything `build` uses. */
  show(from: unknown, build: () => Child[]): boolean {
    const now = JSON.stringify(from) ?? "";
    if (now === this.drawn) return false;
    const first = this.drawn === null;
    this.drawn = now;
    const draw = (): void => {
      const active = document.activeElement;
      const key = active && this.element.contains(active) ? active.getAttribute("data-key") : null;
      const folds = new Map([...this.element.querySelectorAll<HTMLDetailsElement>("details[data-key]")].map((fold) => [fold.dataset["key"], fold.open]));
      const next = document.createDocumentFragment();
      append(next, build());
      for (const fold of next.querySelectorAll<HTMLDetailsElement>("details[data-key]")) fold.open = folds.get(fold.dataset["key"]) ?? fold.open;
      this.element.replaceChildren(next);
      if (key !== null) this.element.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    };
    // The page filling in for the first time grows downwards; after that nothing moves.
    if (first && window.scrollY === 0 && !isField(document.activeElement)) draw();
    else steady(draw);
    return true;
  }
}

/** One reading at a time, at most one a second: asked again meanwhile, it reads once more after. */
export class Reader {
  private running: Promise<void> | null = null;
  private again = false;
  private last = 0;

  constructor(
    private readonly read: () => Promise<void>,
    private readonly gapMs = 1_000,
  ) {}

  ask(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    do {
      this.again = false;
      const wait = this.last + this.gapMs - Date.now();
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      this.last = Date.now();
      await this.read();
    } while (this.again);
  }
}

/** Copies text; false when the browser does not let the page. */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = h("textarea", { attrs: { readonly: "", class: "sr" } });
    box.value = text;
    document.body.append(box);
    box.select();
    const copied = document.execCommand?.("copy") ?? false;
    box.remove();
    return copied;
  }
};
