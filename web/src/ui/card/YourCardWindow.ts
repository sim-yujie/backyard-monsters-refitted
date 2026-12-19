import * as bannersApiReal from "@/api/banners";
import type { BannerEntry, BannerList } from "@/api/banners";
import { recordOwnCard } from "@/api/ownPhoto";
import * as profileApiReal from "@/api/profile";
import type { Profile } from "@/api/profile";
import type { ShownTitle } from "@/api/titles";
import { bannerArt } from "@/game/banners";
import { el } from "@/ui/dom";
import { Popup } from "@/ui/Popup";
import { btn, messageOf } from "@/ui/profile/OwnProfileControls";
import { pictureFrame } from "@/ui/profile/pictureFrame";
import { forgetCardProfile, TitleChooser, type TitlesApi } from "@/ui/profile/titles";
import { cardBanner, cardPlayerOf, playerCard } from "./playerCard";
import "@/ui/profile/titles.css";
import "./yourCard.css";

/**
 * "Your card" (beta 12, owner 18 Dec 2026): tapping your OWN card (in the
 * Profile window, the Account menu's top row or Settings) opens it. The card
 * large on top, drawn again at once with every change, then two tabs:
 *
 * - **Titles**: the title list to pick from (`TitleChooser`, `titles.ts`);
 * - **Banners**: the banners the player owns, the equipped one marked (beta
 *   12 has one, the backyard; no word about banners to come).
 *
 * The card and the tabs stay at the top; only the list scrolls
 * (layout-rules). Root class `win-yourcard`, in the junkyard kit.
 */

export const YOUR_CARD_TEXT = {
  window: "Your card",
  titles: "Titles",
  banners: "Banners",
  equipped: "Equipped",
  loading: "Loading…",
  loadFailed: "Could not load your card. Try again in a moment.",
  bannersFailed: "Could not load your banners. Try again in a moment.",
  equipFailed: "Could not change your banner. Try again in a moment.",
  tabs: "Your card",
} as const;

export type YourCardTab = "titles" | "banners";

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
  readonly onChanged?: (change: { title: ShownTitle | null; banner: string }) => void;
  readonly titlesApi?: TitlesApi;
  readonly bannersApi?: BannersApi;
  readonly profileApi?: CardProfileApi;
}

/** The banners the player owns, to equip one. */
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
    const grid = el("ul", "ycard-banners__grid");
    // Owned banners only: beta 12 says nothing of banners still to come.
    for (const banner of list.banners.filter((one) => one.owned)) grid.append(this.tile(banner, banner.id === list.equipped));
    this.element.replaceChildren(grid, this.note);
  }

  private tile(banner: BannerEntry, on: boolean): HTMLElement {
    const item = el("li", "ycard-banners__item");
    const pick = el("button", `ycard-banner kit-slot${on ? " kit-slot--on ycard-banner--on" : ""}`);
    pick.type = "button";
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
  private readonly cardHolder = el("div", "ycard__card");
  private readonly tabs = new Map<YourCardTab, HTMLButtonElement>();
  private readonly panes = {} as Record<YourCardTab, HTMLElement>;
  private readonly scroll = el("div", "ycard__scroll");
  private titles: TitleChooser | null = null;
  private banners: BannerChooser | null = null;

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
    this.panes.titles = this.titles.element;
    this.panes.banners = this.banners.element;
    for (const [id, label] of [
      ["titles", YOUR_CARD_TEXT.titles],
      ["banners", YOUR_CARD_TEXT.banners],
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
    this.scroll.replaceChildren(this.panes.titles, this.panes.banners);
    this.popup.setHead(this.cardHolder, strip);
    this.popup.setContent(this.scroll);
    this.show(first);
    void this.titles.load();
    void this.banners.load();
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
      playerCard(cardPlayerOf(profile, this.title, this.banner), { size: "large", portrait: pictureFrame(profile), own: true }),
    );
  }

  private changed(): void {
    this.drawCard();
    recordOwnCard({ title: this.title, banner: this.banner });
    forgetCardProfile(this.options.userid);
    this.options.onChanged?.({ title: this.title, banner: this.banner });
  }
}

/** Opens "Your card" in `container`. */
export const openYourCard = (options: YourCardOptions): YourCardWindow => {
  const window = new YourCardWindow(options);
  void window.load();
  return window;
};
