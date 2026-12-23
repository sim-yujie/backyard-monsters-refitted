import { fetchProfile, type Profile } from "@/api/profile";
import * as titlesApi from "@/api/titles";
import type { ShownTitle, TitleEntry, TitleList, TitleRarity } from "@/api/titles";
import { artUrl } from "@/artUrl";
import { achievementArtUrl } from "@/ui/achievements/badge";
import { cardTitleLine, rarityOf, RARITY_WORD, winLine } from "@/ui/card/playerCard";
import { fameStar } from "@/ui/fame/fameStar";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { btn, el, messageOf } from "./OwnProfileControls";
import "./titles.css";

/**
 * Player titles (beta 12; owner 12 Dec 2026 decision 7, round 2 on 18 Dec):
 * the title a player picked shows on their player card (`ui/card/`) as a
 * bold caps line under their name, coloured by how many players hold it
 * (the server's rarity: steel, brass, gold with a shine).
 *
 * The player picks it in "Your card" (`ui/card/YourCardWindow.ts`), whose
 * Titles tab is {@link TitleChooser}: the earned titles as big rows (the
 * worn one says "Equipped"), "No title", then a few locked titles greyed
 * with how to earn them, and "More" for the rest. The winner titles still to
 * win (an event's best only) have their own part under those.
 *
 * Art: each title wears existing painted art (achievement medals, champion
 * and monster portraits, event pieces) in the list; see {@link TITLE_ART}.
 */

export const TITLE_TEXT = {
  none: "No title",
  equipped: "Equipped",
  toEarn: "To earn",
  toWin: "For event winners",
  collected: (earned: number, all: number) => `${earned} / ${all} collected`,
  more: (count: number) => `More (${count})`,
  failed: "Could not change your title. Try again in a moment.",
  loadFailed: "Could not load your titles. Try again in a moment.",
  loading: "Loading…",
} as const;

/** Locked titles shown before "More". */
export const LOCKED_SHOWN = 4;

/** The order of the earned titles. */
const RANK: Readonly<Record<TitleRarity, number>> = { winner: 0, staff: 1, legendary: 2, rare: 3, common: 4 };

type TitleArt = { readonly icon: GameIconName } | { readonly src: string } | { readonly star: true };

const achievement = (id: number): TitleArt => ({ src: achievementArtUrl(id) });
/** Art the page itself ships (`web/public/<path>`). */
const picture = (path: string): TitleArt => ({ src: artUrl(`${import.meta.env.BASE_URL}${path}`) });

/** Each title's painted art, by id; a title missing here wears the Events icon. */
export const TITLE_ART: Readonly<Record<string, TitleArt>> = {
  "wave-breaker": { icon: "swords" },
  overtimer: { icon: "swords" },
  "last-one-standing": { icon: "swords" },
  "brukkarg-breaker": { icon: "fist" },
  "madness-master": { icon: "event" },
  "frostmaw-slayer": picture("portraits/frost/C1-icon.webp"),
  "pumpkin-king": { src: artUrl("/assets/buildings/decorations/pumpkins/mini-pumpkin.modern@2x.webp") },
  "turkey-wrangler": { src: artUrl("/assets/specialevent/thanksgiving/golden-turkey.png") },
  "present-hoarder": picture("events/christmas-2026-present.png"),
  "krallen-keeper": picture("portraits/G5-icon.webp"),
  "deep-diver": picture("portraits/IC1-icon.webp"),
  "pit-boss": picture("ui/pit/badge-cleared-modern.webp"),
  "monster-mentor": achievement(4),
  beastmaster: achievement(5),
  "juice-master": achievement(11),
  "top-of-the-heap": achievement(22),
  "empire-builder": achievement(8),
  "big-bang": achievement(9),
  "party-monster": achievement(25),
  landlord: achievement(27),
  // The winner titles, each its event's picture.
  "madness-king": { icon: "event" },
  warchief: { icon: "fist" },
  "last-bastion": { icon: "swords" },
  frostlord: picture("portraits/frost/C1-icon.webp"),
  // Beta 13.
  "night-watch": achievement(28),
  warpath: achievement(31),
  raider: achievement(32),
  warlord: achievement(33),
  veteran: achievement(35),
  "gold-cap": achievement(37),
  moneybags: achievement(38),
  zookeeper: achievement(40),
  "mad-scientist": achievement(41),
  "yard-saint": achievement(43),
  "gift-machine": achievement(44),
  "always-on": achievement(47),
  nosy: achievement(23),
  "kozus-bane": achievement(26),
  // Fame (beta 13): the star beside every fame number.
  "helping-hand": { star: true },
  "backyard-friend": { star: true },
  "backyard-hero": { star: true },
  founder: { icon: "townhall" },
  architect: { icon: "tools" },
  warden: { icon: "alliance" },
};

/** A title's art, `size` px, decorative (the name beside it says it). */
export const titleArt = (id: string, size: 24 | 32): HTMLElement => {
  const art = TITLE_ART[id] ?? { icon: "event" as const };
  const box = el("span", "title-art");
  box.setAttribute("aria-hidden", "true");
  if ("icon" in art) {
    box.append(gameIcon(art.icon, { size, decorative: true }));
    return box;
  }
  if ("star" in art) {
    const star = fameStar();
    star.style.width = star.style.height = `${size}px`;
    box.append(star);
    return box;
  }
  const image = el("img", "title-art__image");
  image.src = art.src;
  image.alt = "";
  image.width = size;
  image.height = size;
  image.decoding = "async";
  image.draggable = false;
  box.append(image);
  return box;
};

const cardProfiles = new Map<number, Promise<Profile | null>>();

/**
 * A player's profile for their card in the chat strip, fetched once a page
 * (a profile already carries the title, its rarity and the banner).
 */
export const cardProfileOf = (userid: number): Promise<Profile | null> => {
  let known = cardProfiles.get(userid);
  if (!known) {
    known = fetchProfile(userid).catch(() => {
      // A failed read is tried again next time.
      cardProfiles.delete(userid);
      return null;
    });
    cardProfiles.set(userid, known);
  }
  return known;
};

/** Forgets a player's fetched card (their own after a change), or every one. */
export const forgetCardProfile = (userid?: number): void => {
  if (userid === undefined) cardProfiles.clear();
  else cardProfiles.delete(userid);
};

export type TitlesApi = Pick<typeof titlesApi, "fetchTitles" | "showTitle">;

export interface TitleChooserOptions {
  readonly api?: TitlesApi | undefined;
  /** Called with the new shown title after a change. */
  readonly onChanged?: (title: ShownTitle | null) => void;
}

/** The title as the card carries it, from a list entry. */
export const shownOf = (entry: TitleEntry): ShownTitle => ({
  id: entry.id,
  name: entry.name,
  ...(entry.rarity && { rarity: entry.rarity }),
  ...(entry.win && { win: entry.win }),
});

/**
 * The title list to pick from ("Your card" > Titles): the earned ones, No
 * title, then the locked ones with how to earn them. A pick is sent at once
 * and marked Equipped.
 */
export class TitleChooser {
  readonly element: HTMLElement;
  private readonly api: TitlesApi;
  private readonly options: TitleChooserOptions;
  private list: TitleList | null = null;
  private moreOpen = false;
  private busy = false;
  private readonly note = el("p", "title-picker__note");

  constructor(options: TitleChooserOptions = {}) {
    this.options = options;
    this.api = options.api ?? titlesApi;
    this.element = el("div", "title-picker");
    this.note.setAttribute("role", "status");
    this.note.hidden = true;
    this.element.append(el("p", "title-picker__status", TITLE_TEXT.loading));
  }

  async load(): Promise<void> {
    try {
      this.list = await this.api.fetchTitles();
      this.draw();
    } catch (caught) {
      this.element.replaceChildren(el("p", "title-picker__status title-picker__status--error", messageOf(caught, TITLE_TEXT.loadFailed)));
    }
  }

  private draw(): void {
    const list = this.list;
    if (!list) return;
    // The winner titles first, then the rarest: about forty titles need their best on top.
    const earned = list.titles.filter((title) => title.earned).sort((a, b) => RANK[rarityOf(a)] - RANK[rarityOf(b)]);
    const toWin = list.titles.filter((title) => !title.earned && rarityOf(title) === "winner");
    const locked = list.titles.filter((title) => !title.earned && rarityOf(title) !== "winner");

    const mine = el("ul", "title-picker__list");
    // "No title" after the winner titles, not below twenty others.
    const winners = earned.filter((title) => rarityOf(title) === "winner");
    for (const title of winners) mine.append(this.choice(title, title.id === list.shown));
    mine.append(this.choice(null, list.shown === null));
    for (const title of earned.slice(winners.length)) mine.append(this.choice(title, title.id === list.shown));
    const parts: HTMLElement[] = [el("p", "title-picker__count", TITLE_TEXT.collected(earned.length, list.titles.length)), mine, this.note];

    if (locked.length > 0) {
      parts.push(el("h4", "title-picker__head kit-sign", TITLE_TEXT.toEarn));
      const shown = this.moreOpen ? locked : locked.slice(0, LOCKED_SHOWN);
      const rest = el("ul", "title-picker__list title-picker__list--locked");
      for (const title of shown) rest.append(this.lockedRow(title));
      parts.push(rest);
      if (shown.length < locked.length) {
        parts.push(
          btn("title-picker__more", TITLE_TEXT.more(locked.length - shown.length), () => {
            this.moreOpen = true;
            this.draw();
          }),
        );
      }
    }
    if (toWin.length > 0) {
      parts.push(el("h4", "title-picker__head kit-sign", TITLE_TEXT.toWin));
      const rest = el("ul", "title-picker__list title-picker__list--locked");
      for (const title of toWin) rest.append(this.lockedRow(title));
      parts.push(rest);
    }
    this.element.replaceChildren(...parts);
  }

  /** An earned title (or "No title", for null) to pick. */
  private choice(title: TitleEntry | null, on: boolean): HTMLElement {
    const item = el("li", "title-picker__item");
    const pick = el("button", `title-picker__pick kit-slot${on ? " kit-slot--on title-picker__pick--on" : ""}`);
    pick.type = "button";
    pick.setAttribute("aria-pressed", String(on));
    if (title) {
      const rarity = rarityOf(title);
      pick.dataset["title"] = title.id;
      pick.classList.add(`title-picker__pick--${rarity}`);
      const words = el("span", "title-picker__namebox");
      const name = cardTitleLine(shownOf(title), "title-picker__name");
      words.append(name, title.win ? winLine(title.win) : el("span", `title-picker__rarity title-picker__rarity--${rarity}`, RARITY_WORD[rarity]));
      if (rarity === "winner") item.classList.add("title-picker__item--winner");
      pick.append(titleArt(title.id, 32), words);
    } else {
      pick.classList.add("title-picker__pick--none");
      pick.append(el("span", "title-picker__name", TITLE_TEXT.none));
    }
    if (on) pick.append(el("span", "title-picker__on kit-badge", TITLE_TEXT.equipped));
    pick.addEventListener("click", () => void this.pick(title));
    item.append(pick);
    return item;
  }

  private lockedRow(title: TitleEntry): HTMLElement {
    const item = el("li", "title-picker__item title-picker__item--locked");
    item.dataset["title"] = title.id;
    const words = el("span", "title-picker__words");
    if (rarityOf(title) === "winner") item.classList.add("title-picker__item--to-win");
    words.append(rarityOf(title) === "winner" ? cardTitleLine(shownOf(title), "title-picker__name") : el("span", "title-picker__name", title.name), el("span", "title-picker__how", title.how));
    item.append(titleArt(title.id, 32), words);
    return item;
  }

  private async pick(title: TitleEntry | null): Promise<void> {
    const list = this.list;
    if (!list || this.busy) return;
    const id = title?.id ?? null;
    if (id === list.shown) return;
    this.busy = true;
    this.note.hidden = true;
    try {
      const shown = await this.api.showTitle(id);
      this.list = { ...list, shown };
      const entry = list.titles.find((one) => one.id === shown);
      this.draw();
      this.options.onChanged?.(entry ? shownOf(entry) : null);
    } catch (caught) {
      this.note.textContent = messageOf(caught, TITLE_TEXT.failed);
      this.note.hidden = false;
    } finally {
      this.busy = false;
    }
  }
}
