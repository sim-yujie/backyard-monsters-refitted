import * as bannersApiReal from "@/api/banners";
import type { BannerEntry, BannerList } from "@/api/banners";
import { recordOwnCard } from "@/api/ownPhoto";
import * as profileApiReal from "@/api/profile";
import type { Profile } from "@/api/profile";
import type { ShowcaseMedal } from "@/api/showcase";
import type { ShownTitle } from "@/api/titles";
import { bannerArt } from "@/game/banners";
import { el } from "@/ui/dom";
import { Popup } from "@/ui/Popup";
import { btn, messageOf } from "@/ui/profile/OwnProfileControls";
import { pictureFrame } from "@/ui/profile/pictureFrame";
import { forgetCardProfile, TitleChooser, type TitlesApi } from "@/ui/profile/titles";
import { cardBanner, cardPlayerOf, pearlEdge, playerCard } from "./playerCard";
import { medalRow, SHOWCASE_TEXT, ShowcaseChooser, type ShowcaseApi } from "./showcase";
import "@/ui/profile/titles.css";
import "./yourCard.css";

/**
 * "Your card" (beta 12, owner 18 Dec 2026): tapping your OWN card (in the
 * Profile window, the Account menu's top row or Settings) opens it. The card
 * large on top, drawn again at once with every change, then the tabs:
 *
 * - **Titles**: the title list to pick from (`TitleChooser`, `titles.ts`);
 * - **Banners**: the banners the player owns, the equipped one marked, then
 *   the ones to earn with how (beta 13, prototype B "your card, grown");
 * - **Showcase**: up to three earned achievements to pin (`showcase.ts`).
 *
 * The card and the tabs stay at the top; only the list scrolls
 * (layout-rules); on a short, wide screen the card stands beside them instead. Root class `win-yourcard`, in the junkyard kit.
 */

export const YOUR_CARD_TEXT = {
  window: "Your card",
  titles: "Titles",
  banners: "Banners",
  showcase: SHOWCASE_TEXT.name,
  equipped: "Equipped",
  locked: "Locked",
  toEarn: "To earn",
  collected: (owned: number, all: number) => `${owned} / ${all} collected`,
  loading: "Loading…",
  loadFailed: "Could not load your card. Try again in a moment.",
  bannersFailed: "Could not load your banners. Try again in a moment.",
  equipFailed: "Could not change your banner. Try again in a moment.",
  tabs: "Your card",
} as const;

export type YourCardTab = "titles" | "banners" | "showcase";

/** What "Your card" can change, as it is now. */
export interface CardChange {
  readonly title: ShownTitle | null;
  readonly banner: string;
  readonly showcase: readonly ShowcaseMedal[];
}

export type BannersApi = Pick<typeof bannersApiReal, "fetchBanners" | "equipBanner">;
export type CardProfileApi = Pick<typeof profileApiReal, "fetchProfile">;

export interface YourCardOptions {
  /** Where it opens: the overlay's modal layer. */
  readonly container: HTMLElement;
  /** The signed-in player. */
  readonly userid: number;
  /** Their profile when the opener has it; else it is read. */
  readonly profile?: Profile;
  readonly tab?: YourCardTab;
  readonly onClose?: () => void;
  /** After a change, with the card as it is now. */
  readonly onChanged?: (change: CardChange) => void;
  readonly titlesApi?: TitlesApi;
  readonly bannersApi?: BannersApi;
  readonly showcaseApi?: ShowcaseApi;
  readonly profileApi?: CardProfileApi;
}

/** The banners: the owned ones to equip, then the ones to earn and how. */
export class BannerChooser {
  readonly element: HTMLElement;
  private list: BannerList | null = null;
  private busy = false;
  private readonly note = el("p", "title-picker__note");

  constructor(
    private readonly api: BannersApi,
    private readonly onEquipped: (id: string) => void,
  ) {
    this.element = el("div", "ycard-banners");
    this.note.setAttribute("role", "status");
    this.note.hidden = true;
    this.element.append(el("p", "title-picker__status", YOUR_CARD_TEXT.loading));
  }

  async load(): Promise<void> {
    try {
      this.list = await this.api.fetchBanners();
      this.draw();
    } catch (caught) {
      this.element.replaceChildren(el("p", "title-picker__status title-picker__status--error", messageOf(caught, YOUR_CARD_TEXT.bannersFailed)));
    }
  }

  private draw(): void {
    const list = this.list;
    if (!list) return;
    const owned = list.banners.filter((one) => one.owned);
    const locked = list.banners.filter((one) => !one.owned);
    const mine = el("ul", "ycard-banners__grid");
    mine.append(...owned.map((banner) => this.tile(banner, banner.id === list.equipped)));
    const parts: HTMLElement[] = [mine, this.note];
    if (locked.length > 0) {
      parts.unshift(el("p", "ycard-banners__count", YOUR_CARD_TEXT.collected(owned.length, list.banners.length)));
      const rest = el("ul", "ycard-banners__grid");
      rest.append(...locked.map((banner) => this.lockedTile(banner)));
      parts.push(el("h4", "title-picker__head kit-sign", YOUR_CARD_TEXT.toEarn), rest);
    }
    this.element.replaceChildren(...parts);
  }

  /** A banner still to earn: its painting in the dark and how to get it. */
  private lockedTile(banner: BannerEntry): HTMLElement {
    const item = el("li", "ycard-banners__item");
    const tile = el("div", "ycard-banner ycard-banner--locked kit-slot");
    tile.classList.toggle("ycard-banner--pearl", pearlEdge(null, banner.id));
    tile.dataset["banner"] = banner.id;
    const picture = el("span", "ycard-banner__picture");
    picture.append(cardBanner(banner.id, "ycard-banner__image"), el("span", "ycard-banner__lock", YOUR_CARD_TEXT.locked));
    const words = el("span", "ycard-banner__words");
    words.append(el("span", "ycard-banner__name", banner.name || bannerArt(banner.id).name), el("span", "ycard-banner__how", banner.how));
    tile.append(picture, words);
    item.append(tile);
    return item;
  }

  private tile(banner: BannerEntry, on: boolean): HTMLElement {
    const item = el("li", "ycard-banners__item");
    const pick = el("button", `ycard-banner kit-slot${on ? " kit-slot--on ycard-banner--on" : ""}`);
    pick.type = "button";
    pick.classList.toggle("ycard-banner--pearl", pearlEdge(null, banner.id));
    pick.dataset["banner"] = banner.id;
    pick.setAttribute("aria-pressed", String(on));
    const picture = el("span", "ycard-banner__picture");
    picture.append(cardBanner(banner.id, "ycard-banner__image"));
    const words = el("span", "ycard-banner__words");
    words.append(el("span", "ycard-banner__name", banner.name || bannerArt(banner.id).name));
    if (on) words.append(el("span", "ycard-banner__on kit-badge", YOUR_CARD_TEXT.equipped));
    pick.append(picture, words);
    pick.addEventListener("click", () => void this.equip(banner.id));
    item.append(pick);
    return item;
  }

  private async equip(id: string): Promise<void> {
    const list = this.list;
    if (!list || this.busy || id === list.equipped) return;
    this.busy = true;
    this.note.hidden = true;
    try {
      const equipped = await this.api.equipBanner(id);
      this.list = { ...list, equipped };
      this.draw();
      this.onEquipped(equipped);
    } catch (caught) {
      this.note.textContent = messageOf(caught, YOUR_CARD_TEXT.equipFailed);
      this.note.hidden = false;
    } finally {
      this.busy = false;
    }
  }
}

/** The "Your card" window. */
export class YourCardWindow {
  readonly popup: Popup;
  private readonly options: YourCardOptions;
  private profile: Profile | null = null;
  private title: ShownTitle | null = null;
  private banner = "backyard";
  private showcase: readonly ShowcaseMedal[] = [];
  private readonly cardHolder = el("div", "ycard__card");
  private readonly tabs = new Map<YourCardTab, HTMLButtonElement>();
  private readonly panes = {} as Record<YourCardTab, HTMLElement>;
  private readonly scroll = el("div", "ycard__scroll");
  private titles: TitleChooser | null = null;
  private banners: BannerChooser | null = null;
  private medals: ShowcaseChooser | null = null;

  constructor(options: YourCardOptions) {
    this.options = options;
    this.popup = new Popup({
      title: YOUR_CARD_TEXT.window,
      className: "ycard-popup kit win-yourcard",
      ...(options.onClose && { onClose: options.onClose }),
    });
    this.popup.setContent(el("p", "title-picker__status", YOUR_CARD_TEXT.loading)).mount(options.container);
  }

  async load(): Promise<void> {
    try {
      const profile = this.options.profile ?? (await (this.options.profileApi ?? profileApiReal).fetchProfile(this.options.userid));
      this.profile = profile;
      this.title = profile.title ?? null;
      this.banner = profile.banner ?? "backyard";
      this.showcase = profile.showcase ?? [];
      this.build(this.options.tab ?? "titles");
    } catch (caught) {
      this.popup.setContent(el("p", "title-picker__status title-picker__status--error", messageOf(caught, YOUR_CARD_TEXT.loadFailed)));
    }
  }

  private build(first: YourCardTab): void {
    this.drawCard();
    const strip = el("div", "tabs tab-row ycard__tabs");
    strip.setAttribute("role", "tablist");
    strip.setAttribute("aria-label", YOUR_CARD_TEXT.tabs);
    this.titles = new TitleChooser({
      ...(this.options.titlesApi && { api: this.options.titlesApi }),
      onChanged: (title) => {
        this.title = title;
        this.changed();
      },
    });
    this.banners = new BannerChooser(this.options.bannersApi ?? bannersApiReal, (id) => {
      this.banner = id;
      this.changed();
    });
    this.medals = new ShowcaseChooser(
      this.showcase,
      (showcase) => {
        this.showcase = showcase;
        this.changed();
      },
      this.options.showcaseApi,
    );
    this.panes.showcase = this.medals.element;
    this.panes.titles = this.titles.element;
    this.panes.banners = this.banners.element;
    for (const [id, label] of [
      ["titles", YOUR_CARD_TEXT.titles],
      ["banners", YOUR_CARD_TEXT.banners],
      ["showcase", YOUR_CARD_TEXT.showcase],
    ] as const) {
      const tab = btn(`tabs__tab ycard__tab`, label, () => this.show(id));
      tab.classList.remove("btn");
      tab.id = `ycard-tab-${id}`;
      tab.dataset["tab"] = id;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", `ycard-pane-${id}`);
      const pane = this.panes[id];
      pane.id = `ycard-pane-${id}`;
      pane.setAttribute("role", "tabpanel");
      pane.setAttribute("aria-labelledby", tab.id);
      this.tabs.set(id, tab);
      strip.append(tab);
    }
    this.scroll.replaceChildren(this.panes.titles, this.panes.banners, this.panes.showcase);
    this.popup.setHead(this.cardHolder, strip);
    this.popup.setContent(this.scroll);
    this.show(first);
    void this.titles.load();
    void this.banners.load();
    void this.medals.load();
  }

  /** Shows a tab. */
  show(id: YourCardTab): void {
    for (const [tabId, tab] of this.tabs) {
      const on = tabId === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      this.panes[tabId].hidden = !on;
    }
    this.scroll.scrollTop = 0;
  }

  private drawCard(): void {
    const profile = this.profile;
    if (!profile) return;
    this.cardHolder.replaceChildren(
      playerCard(cardPlayerOf(profile, this.title, this.banner), {
        size: "large",
        portrait: pictureFrame(profile),
        own: true,
        onPickTitle: () => this.show("titles"),
        medals: medalRow(this.showcase, () => this.show("showcase")),
      }),
    );
  }

  private changed(): void {
    this.drawCard();
    recordOwnCard({ title: this.title, banner: this.banner });
    forgetCardProfile(this.options.userid);
    this.options.onChanged?.({ title: this.title, banner: this.banner, showcase: this.showcase });
  }
}

/** Opens "Your card" in `container`. */
export const openYourCard = (options: YourCardOptions): YourCardWindow => {
  const window = new YourCardWindow(options);
  void window.load();
  return window;
};
