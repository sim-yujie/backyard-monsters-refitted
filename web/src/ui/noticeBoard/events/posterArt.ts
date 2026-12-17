import type { EventView } from "@/api/events";
import { countdownText, type CountdownTimes } from "@/game/events/eventsModel";
import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { artUrl } from "@/artUrl";
import { championPortrait, monsterPortrait } from "@/game/portraits";
import { waveFeed } from "@/game/waves/waveFeed";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { boardArt, posterIcon, posterPicture } from "../poster";
import { liquidGlass } from "./liquidGlass";

/**
 * The pictures on the Events tab's posters (beta 12), so every event looks
 * right with no new art: a painted poster when one exists (Codex, in both
 * looks), else the event's own banner (its Classic one in the Classic look),
 * else a template made of the game's own art: the event's picture or the
 * events calendar, between two monsters, on a band in the event's colours.
 */

/**
 * The painted posters that exist, by name (`public/noticeboard/poster-<name>-modern.webp`, plus
 * `poster-<name>-classic.webp` for those in {@link CLASSIC_POSTERS}).
 * neon painted `frostmaw`; Codex sol painted the rest (prompts and takes in `art-samples/nb-posters2`;
 * `christmas`, Octo-ooze trimming the tree, in `art-samples/nb-comingup`, owner's pick 17 Dec 2026).
 */
export const PAINTED_POSTERS: ReadonlySet<string> = new Set(["brukkarg", "christmas", "frostmaw", "krallen", "monster-madness", "rookie", "weekend"]);

/**
 * The painted posters with a picture of their own for the Classic look. The rest show their Modern
 * painting in both looks (owner, 16 Dec 2026: "just use modern version. Its just a poster.").
 */
export const CLASSIC_POSTERS: ReadonlySet<string> = new Set(["brukkarg", "frostmaw"]);

/** Which painted poster an event would wear, painted yet or not. */
export const paintedName = (event: Pick<EventView, "id" | "kind">): string | null => {
  if (event.id.startsWith("brukwar-")) return "brukkarg";
  if (event.kind === "monster-madness") return "monster-madness";
  if (event.kind === "frostmaw") return "frostmaw";
  if (event.kind === "krallen") return "krallen";
  if (event.kind === "christmas") return "christmas";
  return null;
};

/** A painted poster by name for the look (`weekend`, `rookie`, ...), or null while it is not painted yet. */
export const paintedArt = (name: string | null, classic: boolean): string | null =>
  name && PAINTED_POSTERS.has(name)
    ? boardArt(`poster-${name}-${classic && CLASSIC_POSTERS.has(name) ? "classic" : "modern"}.webp`)
    : null;

/** The event's painted poster for the look, or null while it has none. */
export const paintedPoster = (event: Pick<EventView, "id" | "kind">, classic: boolean): string | null =>
  paintedArt(paintedName(event), classic);

/** The event's own picture for a template, by kind (files under `public/events/`). */
const KIND_PICTURES: Readonly<Record<string, string>> = {
  christmas: "events/christmas-2026-present.png",
  "monster-madness": "events/monster-madness-logo.png",
};

/** The two monsters either side of a template's picture: the game's own portraits (Flash's in Classic). */
const KIND_MONSTERS: Readonly<Record<string, readonly [string, string]>> = {
  halloween: ["C3", "C6"],
  christmas: ["C1", "C9"],
  "monster-madness": ["C5", "C10"],
  wave: ["C2", "C4"],
  yards: ["C8", "C11"],
  krallen: ["C7", "C12"],
  frostmaw: ["C9", "C13"],
};

const DEFAULT_MONSTERS: readonly [string, string] = ["C1", "C2"];

/** A poster's picture of the event: its banner, else a template band. */
export const eventArt = (event: EventView, classic: boolean, className = "nb-ev__banner"): HTMLElement => {
  const painted = paintedPoster(event, classic);
  if (painted) return paintedBand(painted, className);
  const feed = waveFeed().status;
  const waveBanner = feed && feed.run === event.id ? (classic ? feed.banner.classic : feed.banner.modern) : "";
  const banner = classic && event.bannerClassic ? event.bannerClassic : event.banner || waveBanner || null;
  if (banner) {
    const box = el("div", `${className} nb-ev__band`);
    // The server names the banner by its path on the page (`/events/...`).
    const image = posterPicture(artUrl(banner), "nb-ev__band-img");
    // A banner that does not load leaves the template in its place.
    image.addEventListener("error", () => box.replaceWith(templateArt(event, className)), { once: true });
    box.append(image);
    return box;
  }
  return templateArt(event, className);
};

/** A painted poster's picture as a poster's top band (a crop of its middle; the big view shows it whole). */
export const paintedBand = (art: string, className = "nb-ev__banner"): HTMLElement => {
  const box = el("div", `${className} nb-ev__band nb-ev__band--painted`);
  box.append(posterPicture(art, "nb-ev__band-img"));
  return box;
};

/** The template's middle: the boss, the event's own picture or the events calendar. */
const templateMiddle = (event: Pick<EventView, "id" | "kind">): HTMLElement => {
  const middle = el("span", "nb-ev__band-middle");
  const picture = KIND_PICTURES[event.kind];
  if (event.id.startsWith("brukwar-") || event.id.startsWith("carnage-")) middle.append(posterPicture(brukkargPicture(), "nb-ev__band-boss"));
  else if (event.kind === "krallen") middle.append(posterPicture(championPortrait("G5", 3, "card"), "nb-ev__band-boss"));
  else if (event.kind === "frostmaw") middle.append(posterPicture(championPortrait("G6", 6, "card"), "nb-ev__band-boss"));
  else if (picture) middle.append(posterPicture(artUrl(`${import.meta.env.BASE_URL}${picture}`), "nb-ev__band-pic"));
  else {
    const icon = gameIcon("event", { size: 32, decorative: true, className: "nb-ev__band-icon" });
    icon.sizes = "72px";
    middle.append(icon);
  }
  return middle;
};

/** The template band: the event's picture (or the events calendar) between two of the game's monsters. */
export const templateArt = (event: Pick<EventView, "id" | "kind">, className = "nb-ev__banner"): HTMLElement => {
  const band = el("div", `${className} nb-ev__band nb-ev__band--template nb-ev__band--${event.kind}`);
  const [left, right] = KIND_MONSTERS[event.kind] ?? DEFAULT_MONSTERS;
  band.append(
    posterPicture(monsterPortrait(left, "icon"), "nb-ev__band-monster nb-ev__band-monster--l"),
    templateMiddle(event),
    posterPicture(monsterPortrait(right, "icon"), "nb-ev__band-monster nb-ev__band-monster--r"),
  );
  return band;
};

/**
 * A small square picture of an event for a list row (Coming up's later
 * events): the middle of its painted poster, else its template's middle
 * picture on the event's colours. Never a wide banner squeezed into a square
 * (owner, 17 Dec 2026).
 */
export const eventThumb = (event: Pick<EventView, "id" | "kind">, classic: boolean, className = "nb-soon__art"): HTMLElement => {
  const painted = paintedPoster(event, classic);
  if (painted) return paintedBand(painted, `${className} nb-ev__band--thumb`);
  const band = el("div", `${className} nb-ev__band nb-ev__band--template nb-ev__band--thumb nb-ev__band--${event.kind}`);
  band.append(templateMiddle(event));
  return band;
};

/** The poster's title lettered over a painted picture: the first word, then the rest bigger and gold ("Brukkarg / War"). */
export const posterLettering = (title: string): HTMLElement => {
  const lettering = el("h3", "nb-painted__title");
  const [first, ...rest] = title.split(" ");
  lettering.append(el("span", "nb-painted__line1", first ?? title));
  if (rest.length > 0) lettering.append(el("span", "nb-painted__line2", rest.join(" ")));
  return lettering;
};

/** Longer than any event runs (a year): a run with no real end. */
const FOREVER = 365 * 86_400;

/** A countdown chip ("Ends in 3d 4h") the events plugin's tick moves on (`tickEventsPage`). */
export const countdownLine = (times: CountdownTimes, now: number): HTMLElement => {
  // A run switched on by hand for testing ends in decades: no countdown then.
  if (times.status === "active" && times.endsAt - now > FOREVER) return el("span", "nb-ev__time nb-ev__time--none");
  const chip = el("span", "nb-time nb-ev__time");
  const words = el("span", "", countdownText(times, now));
  words.dataset["countdown"] = times.status;
  words.dataset["startsAt"] = String(times.startsAt);
  words.dataset["endsAt"] = String(times.endsAt);
  if (times.claimUntil != null) words.dataset["claimUntil"] = String(times.claimUntil);
  chip.append(posterIcon("time", 16), words);
  return chip;
};

/** The UTC day number of a unix time: the day part of a daily NEW key. */
export const utcDay = (unixSeconds: number): number => Math.floor(unixSeconds / 86_400);

/**
 * A template band for a poster that is not an event of the list (the
 * weekend, the Rookie Pass) until its painted art lands: the game's own
 * pictures on a band in the poster's colours, `stamp` (its "-30%", "-1h")
 * slapped on the right.
 */
export const featureBand = (
  kind: "weekend" | "rookie",
  middle: HTMLElement,
  stamp: string,
  classic: boolean,
): HTMLElement => {
  const band = el("div", `nb-ev__banner nb-ev__band nb-ev__band--template nb-ev__band--${kind}`);
  const left =
    kind === "weekend"
      ? posterPicture(classic ? artUrl("/assets/popups/build.png") : artUrl("/assets/popups/build.v2.png"), "nb-ev__band-monster nb-ev__band-worker")
      : posterPicture(monsterPortrait("C1", "icon"), "nb-ev__band-monster nb-ev__band-monster--l");
  const right = kind === "rookie" ? [posterPicture(monsterPortrait("C2", "icon"), "nb-ev__band-monster nb-ev__band-monster--r")] : [];
  const box = el("span", "nb-ev__band-middle");
  box.append(middle);
  band.append(left, box, ...right, el("span", `nb-weekend__pct nb-ev__band-stamp`, stamp));
  return band;
};

/* ── Glass cards (owner, 15 Dec 2026) ────────────────────────────────────── */

/** How an event's picture fills its card, by its shape. */
export type GlassArtShape = "painted" | "banner" | "template";

export const glassArtShape = (art: HTMLElement): GlassArtShape =>
  art.classList.contains("nb-ev__band--painted") ? "painted" : art.classList.contains("nb-ev__band--template") ? "template" : "banner";

/**
 * An event card with its picture as the whole card's background and its
 * words and buttons on a floating card of Apple-style Liquid Glass (owner,
 * 15-16 Dec 2026: picked shape C, "apple's liquid glass"; `liquidGlass.ts`). `body`
 * holds the picture first (`art`, from {@link eventArt}, {@link paintedBand}
 * or {@link featureBand}), then everything else, which moves onto the glass.
 *
 * - A painted poster (3:4) covers the card, its top (the face) in the open part.
 * - A template band (the event's colours and two monsters) fills the card, the monsters in the open part.
 * - A wide banner (6:1, 3:1) would lose most of itself covering a tall card,
 *   so it shows whole across the card (at the top on a PC, just above the glass
 *   on a phone's tall card), over a blurred, enlarged copy of itself that fills
 *   the rest of the card.
 */
export const glassCard = (body: HTMLElement, art: HTMLElement): HTMLElement => {
  const shape = glassArtShape(art);
  body.classList.add("nb-glass");
  body.dataset["glassArt"] = shape;
  const panel = el("div", "nb-glass__panel");
  panel.append(...[...body.children].filter((child) => child !== art));
  if (shape === "banner") {
    const bg = el("div", "nb-glass__bg nb-glass__bg--smear");
    const source = art.querySelector("img")?.getAttribute("src");
    if (source) bg.append(posterPicture(source, "nb-glass__smear"));
    bg.addEventListener("click", () => art.click());
    art.classList.add("nb-glass__window", "nb-glass__window--art");
    // The open part above the banner shows its blurred copy: nothing on a PC (the banner on top), most of a
    // phone's tall card (the banner sits on the glass, the blurred scene above it).
    body.replaceChildren(bg, el("div", "nb-glass__window nb-glass__window--above"), art, panel);
  } else {
    art.classList.add("nb-glass__bg");
    body.replaceChildren(art, el("div", "nb-glass__window"), panel);
  }
  liquidGlass(panel);
  return body;
};
