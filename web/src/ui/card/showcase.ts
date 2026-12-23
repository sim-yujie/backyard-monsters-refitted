import { achievementsState, type AchievementView } from "@/api/achievements";
import { saveShowcase, SHOWCASE_MAX, type ShowcaseMedal } from "@/api/showcase";
import { badgeTier } from "@/game/achievements/achievements";
import { achievementBadge } from "@/ui/achievements/badge";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { messageOf } from "@/ui/profile/OwnProfileControls";
import "@/ui/achievements/achievements.css";
import "./showcase.css";

/**
 * The achievement showcase (beta 13, owner 20-23 Dec 2026): a player pins up
 * to three EARNED achievements. Their medals ride the large player card, and
 * their profile shows them with their names to anyone who opens it.
 *
 * - {@link medalRow}: the medals alone, on the card;
 * - {@link showcasePlate}: the profile's plate. A visitor sees nothing when
 *   nothing is pinned; the player's own plate then invites them to pin;
 * - {@link ShowcaseChooser}: "Your card" > Showcase, to pick them.
 *
 * A medal is the achievement's own badge (`ui/achievements/badge.ts`), so one
 * whose painting is still to come wears its stand-in picture on the tier's rim.
 */

export const SHOWCASE_TEXT = {
  name: "Showcase",
  invite: "Pin 3 achievements to show off",
  change: "Change your showcase",
  pinHere: "Empty",
  pick: "Tap a medal below to pin it.",
  full: "3 / 3 pinned. Tap a pinned medal to take it off.",
  fullFirst: "Take one off first, then pick another.",
  earned: (count: number, all: number) => `${count} / ${all} earned`,
  none: "No achievements yet. Earn one, then pin it here for everyone to see.",
  loading: "Loading…",
  loadFailed: "Could not load your achievements. Try again in a moment.",
  saveFailed: "Could not save your showcase. Try again in a moment.",
} as const;

export type MedalSize = "s" | "m" | "l";

/** "Night Watch: Survive 10 wild raids.", or the name alone for a hidden one. */
const aboutOf = (entry: ShowcaseMedal): string => (entry.description ? `${entry.name}: ${entry.description}` : entry.name);

/** One medal; its name and what it was for are its tooltip. */
export const medal = (entry: ShowcaseMedal, size: MedalSize): HTMLElement => {
  const holder = el("span", `sc-medal sc-medal--${size}`);
  holder.title = aboutOf(entry);
  holder.append(achievementBadge(entry.id, badgeTier(entry.shiny), true));
  return holder;
};

/** An empty place: a dashed ring, with a plus where a tap opens the picker. */
const emptyMedal = (size: MedalSize, plus = true): HTMLElement => {
  const ring = el("span", `sc-medal sc-medal--${size} sc-medal--empty`, plus ? "+" : "");
  ring.setAttribute("aria-hidden", "true");
  return ring;
};

const namesOf = (medals: readonly ShowcaseMedal[]): string => medals.map((entry) => entry.name).join(", ");

/**
 * The medals for the card's corner. With `onEdit` (the player's own card in
 * "Your card") it is a button to the Showcase tab, and empty places show; null
 * when there is nothing to draw.
 */
export const medalRow = (medals: readonly ShowcaseMedal[], onEdit?: () => void): HTMLElement | null => {
  if (medals.length === 0 && !onEdit) return null;
  const row = onEdit ? el("button", "sc-row sc-row--edit") : el("span", "sc-row");
  row.append(...medals.map((entry) => medal(entry, "s")));
  if (row instanceof HTMLButtonElement) {
    row.type = "button";
    if (medals.length === 0) for (let index = 0; index < SHOWCASE_MAX; index++) row.append(emptyMedal("s"));
    row.title = medals.length === 0 ? SHOWCASE_TEXT.invite : SHOWCASE_TEXT.change;
    row.setAttribute("aria-label", medals.length === 0 ? SHOWCASE_TEXT.invite : `${SHOWCASE_TEXT.change}: ${namesOf(medals)}`);
    row.addEventListener("click", () => onEdit?.());
  } else {
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", `${SHOWCASE_TEXT.name}: ${namesOf(medals)}`);
  }
  return row;
};

/**
 * The profile's plate: each medal with its name; a visitor's tap on one says
 * what it was for on a line below. `onEdit` on the player's own profile makes
 * the plate a button to the Showcase tab (the key in its corner says so),
 * inviting them while it is empty; for a visitor an empty showcase is null.
 */
export const showcasePlate = (medals: readonly ShowcaseMedal[], onEdit?: () => void): HTMLElement | null => {
  if (medals.length === 0 && !onEdit) return null;
  const plate = onEdit ? el("button", "sc-plate sc-plate--edit") : el("div", "sc-plate");
  plate.append(el("span", "sc-label", SHOWCASE_TEXT.name));
  const cells = el("span", "sc-plate__medals");
  const about = el("span", "sc-plate__about");
  about.setAttribute("role", "status");
  about.hidden = true;
  for (const entry of medals) {
    const cell = onEdit ? el("span", "sc-cell") : el("button", "sc-cell");
    cell.append(medal(entry, "m"), el("span", "sc-cell__name", entry.name));
    if (cell instanceof HTMLButtonElement) {
      cell.type = "button";
      cell.addEventListener("click", () => {
        const same = !about.hidden && about.textContent === aboutOf(entry);
        about.textContent = aboutOf(entry);
        about.hidden = same;
        if (!same) about.scrollIntoView?.({ block: "nearest" });
      });
    }
    cells.append(cell);
  }
  if (plate instanceof HTMLButtonElement) {
    const key = el("span", "pcard__key sc-plate__key");
    key.setAttribute("aria-hidden", "true");
    key.append(gameIcon("tools", { size: 16, decorative: true }));
    plate.append(key);
    plate.type = "button";
    if (medals.length === 0) {
      plate.classList.add("sc-plate--empty");
      for (let index = 0; index < SHOWCASE_MAX; index++) cells.append(emptyMedal("m"));
    }
    plate.title = medals.length === 0 ? SHOWCASE_TEXT.invite : SHOWCASE_TEXT.change;
    plate.addEventListener("click", () => onEdit?.());
  }
  plate.append(cells);
  if (!onEdit) plate.append(about);
  if (medals.length === 0) plate.append(el("span", "sc-plate__invite", SHOWCASE_TEXT.invite));
  return plate;
};

export interface ShowcaseApi {
  readonly state: typeof achievementsState;
  readonly save: typeof saveShowcase;
}

type Places = readonly (ShowcaseMedal | null)[];

const EMPTY: Places = Array.from({ length: SHOWCASE_MAX }, () => null);
const placesOf = (medals: readonly ShowcaseMedal[]): Places => EMPTY.map((_, index) => medals[index] ?? null);
const pinnedIn = (places: Places): ShowcaseMedal[] => places.filter((place) => place !== null);

/**
 * The three places on top, then every earned achievement, the best medals
 * first. A tap on a medal pins it in the first empty place, a tap on a pinned
 * one (above or below) takes it off. Each tap shows at once and is saved; taps
 * made while a save is on its way go together in the next one.
 */
export class ShowcaseChooser {
  readonly element = el("div", "sc-picker");
  private earned: readonly AchievementView[] | null = null;
  private total = 0;
  private places: Places;
  /** The showcase as the server last had it. */
  private saved: readonly ShowcaseMedal[];
  private saving = false;
  private readonly note = el("p", "sc-picker__note");

  constructor(
    showcase: readonly ShowcaseMedal[],
    private readonly onChanged: (showcase: readonly ShowcaseMedal[]) => void,
    private readonly api: ShowcaseApi = { state: achievementsState, save: saveShowcase },
  ) {
    this.saved = showcase;
    this.places = placesOf(showcase);
    this.note.setAttribute("role", "status");
    this.element.append(el("p", "title-picker__status", SHOWCASE_TEXT.loading));
  }

  async load(): Promise<void> {
    try {
      const { achievements } = await this.api.state();
      this.total = achievements.length;
      this.earned = achievements.filter((entry) => entry.status === "earned").sort((a, b) => b.shiny - a.shiny || a.id - b.id);
      this.draw();
    } catch (caught) {
      this.element.replaceChildren(el("p", "title-picker__status title-picker__status--error", messageOf(caught, SHOWCASE_TEXT.loadFailed)));
    }
  }

  private toggle(entry: ShowcaseMedal): void {
    const at = this.places.findIndex((place) => place?.id === entry.id);
    const to = at >= 0 ? at : this.places.indexOf(null);
    if (to < 0) {
      this.say(SHOWCASE_TEXT.fullFirst, true);
      return;
    }
    const { id, name, shiny, description } = entry;
    this.places = this.places.map((place, index) => (index !== to ? place : at >= 0 ? null : { id, name, shiny, ...(description && { description }) }));
    this.changed();
    void this.save();
  }

  /** Draws the places as they are now and tells the card. */
  private changed(): void {
    this.draw();
    this.onChanged(pinnedIn(this.places));
  }

  private async save(): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      for (;;) {
        const wanted = pinnedIn(this.places);
        if (wanted.map((entry) => entry.id).join() === this.saved.map((entry) => entry.id).join()) break;
        await this.api.save(wanted.map((entry) => entry.id));
        this.saved = wanted;
      }
    } catch (caught) {
      this.places = placesOf(this.saved);
      this.changed();
      this.say(messageOf(caught, SHOWCASE_TEXT.saveFailed), true);
    } finally {
      this.saving = false;
    }
  }

  private say(words: string, warn = false): void {
    this.note.textContent = words;
    this.note.classList.toggle("sc-picker__note--warn", warn);
  }

  private draw(): void {
    const earned = this.earned;
    if (!earned) return;
    // The keyboard stays on the medal it pressed though the list is drawn again.
    const held = this.element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset["key"] : undefined;
    const pinned = pinnedIn(this.places).length;
    this.say(pinned >= SHOWCASE_MAX ? SHOWCASE_TEXT.full : SHOWCASE_TEXT.pick);
    this.note.hidden = earned.length === 0;

    const slots = el("div", "sc-slots");
    slots.append(...this.places.map((place, index) => this.slot(place, index)));
    const parts: HTMLElement[] = [el("p", "title-picker__count", SHOWCASE_TEXT.earned(earned.length, this.total)), slots, this.note];
    if (earned.length === 0) parts.push(el("p", "sc-picker__none", SHOWCASE_TEXT.none));
    else {
      const grid = el("ul", "sc-grid");
      grid.append(...earned.map((entry) => this.pick(entry, pinned >= SHOWCASE_MAX)));
      parts.push(grid);
    }
    this.element.replaceChildren(...parts);
    if (held) this.element.querySelector<HTMLElement>(`[data-key="${held}"]`)?.focus({ preventScroll: true });
  }

  private slot(place: ShowcaseMedal | null, index: number): HTMLElement {
    if (!place) {
      const empty = el("span", "sc-slot sc-slot--empty");
      empty.append(emptyMedal("l", false), el("span", "sc-slot__name", SHOWCASE_TEXT.pinHere));
      return empty;
    }
    const slot = el("button", "sc-slot");
    slot.type = "button";
    slot.dataset["key"] = `slot-${index}`;
    slot.setAttribute("aria-label", `Take ${place.name} off your showcase`);
    const off = el("span", "sc-slot__off", "×");
    off.setAttribute("aria-hidden", "true");
    const picture = medal(place, "l");
    picture.append(off);
    slot.append(picture, el("span", "sc-slot__name", place.name));
    slot.addEventListener("click", () => this.toggle(place));
    return slot;
  }

  private pick(entry: AchievementView, full: boolean): HTMLElement {
    const at = this.places.findIndex((place) => place?.id === entry.id);
    const item = el("li", "sc-grid__item");
    const pick = el("button", `sc-pick kit-slot${at >= 0 ? " kit-slot--on sc-pick--on" : full ? " sc-pick--full" : ""}`);
    pick.type = "button";
    pick.dataset["key"] = `pick-${entry.id}`;
    pick.dataset["achievement"] = String(entry.id);
    pick.setAttribute("aria-pressed", String(at >= 0));
    pick.title = entry.description;
    pick.append(medal(entry, "m"), el("span", "sc-pick__name", entry.name));
    if (at >= 0) pick.append(el("span", "sc-pick__pin", String(at + 1)));
    pick.addEventListener("click", () => this.toggle(entry));
    item.append(pick);
    return item;
  }
}
