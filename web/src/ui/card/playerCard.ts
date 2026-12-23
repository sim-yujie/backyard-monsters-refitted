import type { Profile } from "@/api/profile";
import type { ShownTitle, TitleRarity, TitleWin } from "@/api/titles";
import { bannerArt, bannerSrc } from "@/game/banners";
import { el } from "@/ui/dom";
import { fameCount } from "@/ui/fame/fameStar";
import { gameIcon } from "@/ui/gameIcon";
import "./playerCard.css";

/**
 * The player card (beta 12, owner 18 Dec 2026, after Valorant's): a wide
 * painted banner, the player's portrait, their name big, the title they
 * picked as a bold caps line under it in its rarity's colour, and their level
 * and alliance. The title and the level sit on the banner's darker left side.
 *
 * One component, drawn in a few sizes:
 * - `full`: the Profile window's head (own and other players');
 * - `large`: the top of the "Your card" window (`YourCardWindow.ts`);
 * - `strip`: one thin row, no portrait or tags: the chat name strip and
 *   Settings' "Your card" row;
 * - the HUD's own chip borrows the banner and the title line
 *   ({@link cardBanner}, {@link cardTitleLine}; `AccountMenu.ts`).
 *
 * Built to be reused where a player shows (beta 13: attack start, the "you
 * were attacked" alert, the Map Room yard card, the Leaderboard, the Alliance
 * list, share pictures, Hall of Fame posters): give it a {@link CardPlayer}.
 *
 * The class names start `pcard` (`kit-card` is the Starter Kits').
 */

export type CardSize = "full" | "large" | "strip";

/** What a card shows of a player. */
export interface CardPlayer {
  readonly userid: number;
  readonly name: string;
  readonly title: ShownTitle | null;
  /** The banner's id; null or absent for the default. */
  readonly banner?: string | null;
  /** Absent: no level tag. */
  readonly level?: number | null;
  readonly alliance?: string | null;
  /** Their all-time fame (beta 13), a gold star and a number beside the level; absent: none. Never on a strip. */
  readonly fame?: number | null;
}

export interface CardOptions {
  readonly size: CardSize;
  /** The portrait (the profile's photo frame); `full` and `large` only. */
  readonly portrait?: HTMLElement | null;
  /** Shown before the name (a friend's marker). */
  readonly badge?: HTMLElement | null;
  /** Makes the card a button: the own card opens "Your card", the chat strip's the profile. */
  readonly onOpen?: () => void;
  /** The button's spoken name and tooltip. */
  readonly openLabel?: string;
  /**
   * The player's OWN card: a small key in its corner says it can be changed,
   * and with no title it says "Pick a title" in the title's place.
   */
  readonly own?: boolean;
  /** With `own` and no title: makes "Pick a title" a button of its own (on a card that is not one). */
  readonly onPickTitle?: () => void;
  /** Their pinned medals (`showcase.ts` `medalRow`), in the lower right corner; `large` only. */
  readonly medals?: HTMLElement | null;
}

export const CARD_TEXT = {
  open: "Your card: change your title and banner",
  pickTitle: "Pick a title",
  level: "Level",
  alliance: "Alliance",
} as const;

export const RARITY_WORD: Readonly<Record<TitleRarity, string>> = {
  common: "Common",
  rare: "Rare",
  legendary: "Legendary",
  winner: "Winner",
  staff: "Staff",
};

/** A title's rarity; an older server sends none: common. */
export const rarityOf = (title: { readonly rarity?: TitleRarity | undefined }): TitleRarity => title.rarity ?? "common";

/** Whether a card has the glowing pearl edge: under a winner title, or on a card only an event's winners own. */
export const pearlEdge = (title: ShownTitle | null, banner: string | null | undefined): boolean =>
  (title !== null && rarityOf(title) === "winner") || bannerArt(banner).winner === true;

/** What a card shows of a profile. */
export const cardPlayerOf = (profile: Profile, title: ShownTitle | null = profile.title ?? null, banner?: string): CardPlayer => ({
  userid: profile.userid,
  name: profile.username,
  title,
  banner: banner ?? profile.banner ?? null,
  level: profile.stats.level,
  alliance: profile.stats.alliance,
  fame: profile.stats.fame ?? null,
});

/** The banner painting, decorative, cropped to the card by CSS. */
export const cardBanner = (id: string | null | undefined, className = "pcard__banner"): HTMLImageElement => {
  const art = bannerArt(id);
  const image = el("img", className);
  image.src = bannerSrc(art.id);
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  image.dataset["banner"] = art.id;
  image.style.objectPosition = art.focus;
  image.setAttribute("aria-hidden", "true");
  return image;
};

const SVG = "http://www.w3.org/2000/svg";

/** The small crown before a winner title. */
const crown = (): SVGSVGElement => {
  const picture = document.createElementNS(SVG, "svg");
  picture.setAttribute("class", "pcard-title__crown");
  picture.setAttribute("viewBox", "0 0 24 20");
  picture.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(SVG, "path");
  shape.setAttribute("d", "M2 5l5 5 5-8 5 8 5-5-2 10H4zM4 16.5h16v2.8H4z");
  picture.append(shape);
  return picture;
};

/** A winner title's name longer than this is drawn a little smaller, to fit a phone's card. */
const LONG_WINNER_NAME = 14;
/** Any other title longer than this ("Backyard Friend") likewise. */
const LONG_NAME = 12;

/** A win in words: "#1 Wild Monster Invasion". */
export const winWords = (win: TitleWin): string => `#${win.place} ${win.event}`;

/** The small line under a winner title: its place and event. */
export const winLine = (win: TitleWin): HTMLElement => el("span", "pcard-win", winWords(win));

/**
 * The title as its caps line, coloured by rarity: steel (common), brass
 * (rare), gold with a shine (legendary), and for an event's winners a crown
 * and moving pearl colours; a staff title magma red. The rarity's word (or
 * the win) is its tooltip.
 */
export const cardTitleLine = (title: ShownTitle, className = "pcard__title"): HTMLElement => {
  const rarity = rarityOf(title);
  const line = el("span", `${className} pcard-title pcard-title--${rarity}`);
  if (rarity === "winner") {
    line.append(crown(), el("span", "pcard-title__words", title.name));
    line.classList.toggle("pcard-title--long", title.name.length > LONG_WINNER_NAME);
  } else {
    line.textContent = title.name;
    line.classList.toggle("pcard-title--long", title.name.length > LONG_NAME);
  }
  line.dataset["title"] = title.id;
  line.dataset["rarity"] = rarity;
  line.title = `${title.name} (${title.win ? winWords(title.win) : RARITY_WORD[rarity]})`;
  return line;
};

/** The level as a small orange plate, "LV 37". */
const levelTag = (level: number): HTMLElement => {
  const plate = el("span", "pcard__lv");
  plate.title = CARD_TEXT.level;
  plate.setAttribute("aria-label", `${CARD_TEXT.level} ${level}`);
  plate.append(el("span", "pcard__lv-word", "LV"), el("span", "pcard__lv-value", String(level)));
  return plate;
};

/** The alliance's name on a small steel tag. */
const allianceTag = (alliance: string): HTMLElement => {
  const tag = el("span", "pcard__ally");
  tag.title = CARD_TEXT.alliance;
  tag.setAttribute("aria-label", `${CARD_TEXT.alliance}: ${alliance}`);
  tag.append(gameIcon("alliance", { size: 16, decorative: true }), el("span", "pcard__ally-name", alliance));
  return tag;
};

/** A player's card. */
export const playerCard = (player: CardPlayer, options: CardOptions): HTMLElement => {
  const own = options.own === true;
  const card = options.onOpen ? el("button", `pcard pcard--${options.size} pcard--button`) : el("div", `pcard pcard--${options.size}`);
  if (own) card.classList.add("pcard--own");
  card.classList.toggle("pcard--pearl", pearlEdge(player.title, player.banner));
  // A winner title has a third line: its place and event.
  if (player.title && rarityOf(player.title) === "winner") card.classList.add("pcard--winner");
  if (card instanceof HTMLButtonElement) {
    card.type = "button";
    const label = options.openLabel ?? (own ? CARD_TEXT.open : player.name);
    card.setAttribute("aria-label", label);
    card.title = label;
    card.addEventListener("click", () => options.onOpen?.());
  }
  card.dataset["userid"] = String(player.userid);
  card.append(cardBanner(player.banner), el("span", "pcard__shade"));

  let holder: HTMLElement | null = null;
  if (options.size !== "strip" && options.portrait) {
    holder = el("span", "pcard__portrait");
    holder.append(options.portrait);
    card.append(holder);
  }

  const words = el("span", "pcard__words");
  const name = el("span", "pcard__name");
  // A friend's marker rides the portrait's corner (the name keeps its room); with no portrait it leads the name.
  if (options.badge) {
    if (holder) {
      options.badge.classList.add("pcard__badge");
      holder.append(options.badge);
    } else name.append(options.badge);
  }
  name.append(el("span", "pcard__name-text", player.name));
  words.append(name);
  if (player.title) {
    words.append(cardTitleLine(player.title));
    if (player.title.win) words.append(winLine(player.title.win));
  } else if (own) {
    const pick = el(options.onPickTitle ? "button" : "span", "pcard__title pcard__title--none", CARD_TEXT.pickTitle);
    if (pick instanceof HTMLButtonElement) {
      pick.type = "button";
      pick.addEventListener("click", () => options.onPickTitle?.());
    }
    words.append(pick);
  }

  if (options.size !== "strip") {
    const tags = el("span", "pcard__tags");
    const numbers = el("span", "pcard__numbers");
    if (typeof player.level === "number") numbers.append(levelTag(player.level));
    if (typeof player.fame === "number") {
      const fame = fameCount(player.fame, "pcard__fame");
      fame.classList.toggle("pcard__fame--none", player.fame === 0);
      numbers.append(fame);
    }
    if (numbers.childElementCount > 0) tags.append(numbers);
    if (player.alliance) tags.append(allianceTag(player.alliance));
    if (tags.childElementCount > 0) words.append(tags);
  }
  card.append(words);
  if (options.medals) {
    card.classList.add("pcard--medals");
    card.append(options.medals);
  }

  if (own && options.onOpen) {
    const key = el("span", "pcard__key");
    key.setAttribute("aria-hidden", "true");
    key.append(gameIcon("tools", { size: 16, decorative: true }));
    // On the portrait's corner (an edit badge), so the banner's right side stays clear.
    if (holder) {
      key.classList.add("pcard__key--portrait");
      holder.append(key);
    } else card.append(key);
  } else if (options.onOpen) {
    // Someone else's card that opens more (the chat strip's: their profile).
    const more = el("span", "pcard__more", "›");
    more.setAttribute("aria-hidden", "true");
    card.append(more);
  }
  return card;
};
