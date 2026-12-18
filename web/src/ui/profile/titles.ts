import * as titlesApi from "@/api/titles";
import type { ShownTitle, TitleEntry, TitleList } from "@/api/titles";
import { artUrl } from "@/artUrl";
import { badgeArtUrl } from "@/ui/achievements/badge";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { btn, el, messageOf } from "./OwnProfileControls";
import "./titles.css";

/**
 * Player titles in the profile (beta 12, owner 12 Dec 2026 decision 7, desk
 * 18 Dec "titles=now"): the title a player picked shows under their name on
 * a small orange tin plate, in their own profile and in every profile other
 * players open (from chat, Friends, ...). Chat lines carry no title (owner:
 * the chat title options were too cluttered); tapping a name in chat leads to
 * the profile, where it shows.
 *
 * On their own profile (the profile window's editor and Settings > Account) a
 * "Change" button opens the picker: the earned titles as big rows (the shown
 * one on the orange rim, saying "Showing"), "No title", then a few locked
 * titles greyed with how to earn them, and "More" for the rest.
 *
 * Art: each title wears existing painted art (achievement medals, champion
 * and monster portraits, event pieces); see {@link TITLE_ART}.
 */

export const TITLE_TEXT = {
  window: "Titles",
  change: "Change",
  changeLabel: "Change your title",
  none: "No title",
  showing: "Showing",
  toEarn: "To earn",
  more: (count: number) => `More (${count})`,
  failed: "Could not change your title. Try again in a moment.",
  loadFailed: "Could not load your titles. Try again in a moment.",
  loading: "Loading…",
} as const;

/** Locked titles shown before "More". */
export const LOCKED_SHOWN = 4;

type TitleArt = { readonly icon: GameIconName } | { readonly src: string };

const achievement = (id: number): TitleArt => ({ src: badgeArtUrl(id) });
/** Art the page itself ships (`web/public/<path>`). */
const picture = (path: string): TitleArt => ({ src: artUrl(`${import.meta.env.BASE_URL}${path}`) });
/** Art the game server ships (`/assets/...`). */
const asset = (path: string): TitleArt => ({ src: artUrl(path) });

/** Each title's painted art, by id; a title missing here wears the Events icon. */
export const TITLE_ART: Readonly<Record<string, TitleArt>> = {
  "wave-breaker": { icon: "swords" },
  overtimer: { icon: "swords" },
  "last-one-standing": { icon: "swords" },
  "brukkarg-breaker": { icon: "fist" },
  "madness-master": { icon: "event" },
  "frostmaw-slayer": picture("portraits/frost/C1-icon.webp"),
  "pumpkin-king": asset("/assets/buildings/decorations/pumpkins/mini-pumpkin.modern@2x.webp"),
  "turkey-wrangler": asset("/assets/specialevent/thanksgiving/golden-turkey.png"),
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

/** The shown title on its tin plate: art and name. */
export const titlePlate = (title: ShownTitle): HTMLElement => {
  const plate = el("span", "title-plate");
  plate.dataset["title"] = title.id;
  plate.title = title.name;
  plate.append(titleArt(title.id, 24), el("span", "title-plate__name", title.name));
  return plate;
};

export interface TitleRowOptions {
  /** The shown title now. */
  readonly title: ShownTitle | null;
  /** Where the picker opens: the overlay's modal layer. */
  readonly container: HTMLElement;
  /** Called with the new shown title after a change. */
  readonly onChanged?: (title: ShownTitle | null) => void;
  readonly api?: TitlesApi;
}

export type TitlesApi = Pick<typeof titlesApi, "fetchTitles" | "showTitle">;

/**
 * The row on the player's own profile: the shown title (or "No title") and
 * Change, which opens the picker. Redraws itself after a change.
 */
export const ownTitleRow = (options: TitleRowOptions): HTMLElement => {
  const row = el("div", "title-row");
  let current = options.title;
  const draw = (): void => {
    const shown = current ? titlePlate(current) : el("span", "title-row__none", TITLE_TEXT.none);
    const change = btn("title-row__change", TITLE_TEXT.change, () => {
      openTitlePicker({
        container: options.container,
        api: options.api,
        onChanged: (title) => {
          current = title;
          draw();
          options.onChanged?.(title);
        },
      });
    });
    change.setAttribute("aria-label", TITLE_TEXT.changeLabel);
    row.replaceChildren(shown, change);
  };
  draw();
  return row;
};

export interface TitlePickerOptions {
  readonly container: HTMLElement;
  readonly api?: TitlesApi | undefined;
  readonly onChanged?: (title: ShownTitle | null) => void;
  readonly onClose?: () => void;
}

/** The picker window. */
export class TitlePicker {
  readonly popup: Popup;
  private readonly api: TitlesApi;
  private readonly options: TitlePickerOptions;
  private list: TitleList | null = null;
  private moreOpen = false;
  private busy = false;
  private readonly note = el("p", "title-picker__note");

  constructor(options: TitlePickerOptions) {
    this.options = options;
    this.api = options.api ?? titlesApi;
    this.popup = new Popup({
      title: TITLE_TEXT.window,
      className: "title-picker-popup kit",
      ...(options.onClose && { onClose: options.onClose }),
    });
    this.note.setAttribute("role", "status");
    this.note.hidden = true;
    this.popup.setContent(el("p", "title-picker__status", TITLE_TEXT.loading)).mount(options.container);
  }

  async load(): Promise<void> {
    try {
      this.list = await this.api.fetchTitles();
      this.draw();
    } catch (caught) {
      this.popup.setContent(el("p", "title-picker__status title-picker__status--error", messageOf(caught, TITLE_TEXT.loadFailed)));
    }
  }

  private draw(): void {
    const list = this.list;
    if (!list) return;
    const body = el("div", "title-picker");
    const earned = list.titles.filter((title) => title.earned);
    const locked = list.titles.filter((title) => !title.earned);

    const mine = el("ul", "title-picker__list");
    for (const title of earned) mine.append(this.choice(title, title.id === list.shown));
    mine.append(this.choice(null, list.shown === null));
    body.append(mine, this.note);

    if (locked.length > 0) {
      body.append(el("h4", "title-picker__head kit-sign", TITLE_TEXT.toEarn));
      const shown = this.moreOpen ? locked : locked.slice(0, LOCKED_SHOWN);
      const rest = el("ul", "title-picker__list title-picker__list--locked");
      for (const title of shown) rest.append(this.lockedRow(title));
      body.append(rest);
      if (shown.length < locked.length) {
        const more = btn("title-picker__more", TITLE_TEXT.more(locked.length - shown.length), () => {
          this.moreOpen = true;
          this.draw();
        });
        body.append(more);
      }
    }
    this.popup.setContent(body);
  }

  /** An earned title (or "No title", for null) to pick. */
  private choice(title: TitleEntry | null, on: boolean): HTMLElement {
    const item = el("li", "title-picker__item");
    const pick = el("button", `title-picker__pick kit-slot${on ? " kit-slot--on title-picker__pick--on" : ""}`);
    pick.type = "button";
    pick.setAttribute("aria-pressed", String(on));
    if (title) {
      pick.dataset["title"] = title.id;
      pick.append(titleArt(title.id, 32), el("span", "title-picker__name", title.name));
    } else {
      pick.classList.add("title-picker__pick--none");
      pick.append(el("span", "title-picker__name", TITLE_TEXT.none));
    }
    if (on) pick.append(el("span", "title-picker__on kit-badge", TITLE_TEXT.showing));
    pick.addEventListener("click", () => void this.pick(title));
    item.append(pick);
    return item;
  }

  private lockedRow(title: TitleEntry): HTMLElement {
    const item = el("li", "title-picker__item title-picker__item--locked");
    item.dataset["title"] = title.id;
    const words = el("span", "title-picker__words");
    words.append(el("span", "title-picker__name", title.name), el("span", "title-picker__how", title.how));
    item.append(titleArt(title.id, 32), words);
    return item;
  }

  private async pick(title: TitleEntry | null): Promise<void> {
    const list = this.list;
    if (!list || this.busy) return;
    const id = title?.id ?? null;
    if (id === list.shown) {
      this.popup.close();
      return;
    }
    this.busy = true;
    this.note.hidden = true;
    try {
      const shown = await this.api.showTitle(id);
      const entry = list.titles.find((one) => one.id === shown);
      this.options.onChanged?.(entry ? { id: entry.id, name: entry.name } : null);
      this.popup.close();
    } catch (caught) {
      this.note.textContent = messageOf(caught, TITLE_TEXT.failed);
      this.note.hidden = false;
    } finally {
      this.busy = false;
    }
  }
}

/** Opens the picker in `container`. */
export const openTitlePicker = (options: TitlePickerOptions): TitlePicker => {
  const picker = new TitlePicker(options);
  void picker.load();
  return picker;
};
