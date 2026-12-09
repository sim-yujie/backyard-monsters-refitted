import type { OffsetCell } from "@/game/HexGrid";
import { IDLE_HELPER_URL } from "@/game/maproom/mapPicture";
import {
  campGroupOn,
  CampState,
  filterOn,
  KitFilter,
  MAP_TRIBES,
  NO_FILTER,
  outpostGroupOn,
  type FilterCount,
  type MapFilter,
} from "@/game/maproom/mapFilter";
import { tribePictureUrl } from "@/game/maproom/tribeAvatars";
import { button, el, icon } from "@/ui/maproom1/icons";

/**
 * The map filter panel (owner, 9 Dec 2026: "better filters, more MR2"). The tool row's Filter
 * button opens it on every screen; it replaced the Starter Kit row (#334), which lives on inside
 * it, so there is one place to filter the map.
 *
 * - Your outposts: the Starter Kit, "Only idle workers", and a button per outpost whose worker
 *   is free, which centres the map on it.
 * - Monster camps: all, not destroyed or destroyed (by anyone; it regrows in 12 hours; owner 9 Dec:
 *   the world's shared state is enough, no "cleared by me"), and one or more tribes (no level
 *   range, owner 9 Dec).
 * - How many loaded cells stay bright, and Clear.
 *
 * Nothing is remembered: the map opens with no filter every time (owner, 9 Dec 2026).
 *
 * A view only, as the kit row was: it says what is picked, the scene works out what that means
 * and tells it the idle outposts and the count. Escape, a press outside, the close button or the
 * Filter button again closes it.
 */

export interface IdleOutpost {
  readonly cell: OffsetCell;
  /** The outpost's name, or "240, 209" when it has none. */
  readonly label: string;
}

export interface MapFilterControlOptions {
  readonly onFilterChange: (filter: MapFilter) => void;
  /** Centres the map on an idle outpost. */
  readonly onJump: (cell: OffsetCell) => void;
  /** The panel opened: the scene sends the idle outposts and the count. */
  readonly onOpen?: () => void;
}

export const MAP_FILTER_TEXT = {
  button: "Filter",
  title: "Filter the map",
  tooltip: "Filter outposts and monster camps",
  outposts: "Your outposts",
  kit: "Starter Kit",
  idleOnly: "Only idle workers",
  camps: "Monster camps",
  campStatus: "Camp status: the same for every player",
  destroyedHint: "Any player can destroy a camp. It regrows 12 hours later.",
  tribes: "Tribe",
  tribesLabel: "Tribes: pick one or more",
  allTribes: "All",
  clear: "Clear all",
  countNote: "Dimmed means not a match. Only the part of the map loaded so far is counted.",
  off: "Nothing filtered: the whole map shows.",
} as const;

const KIT_OPTIONS: { value: KitFilter; label: string }[] = [
  { value: KitFilter.ALL, label: "All" },
  { value: KitFilter.NONE, label: "No kit" },
  { value: KitFilter.REGULAR, label: "Regular" },
  { value: KitFilter.MEGA, label: "Mega" },
  { value: KitFilter.ULTRA, label: "Ultra" },
];

const CAMP_OPTIONS: { value: CampState; label: string }[] = [
  { value: CampState.ALL, label: "All" },
  { value: CampState.STANDING, label: "Not destroyed" },
  { value: CampState.DESTROYED, label: "Destroyed" },
];

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** The words for what stays bright, e.g. "Matches on the map: 2 outposts and 118 camps". */

/** How many filters are on, for the Filter button's badge. */
export const activeFilterCount = (filter: MapFilter): number =>
  Number(filter.kit !== KitFilter.ALL) + Number(filter.idleOnly) + Number(filter.camps !== CampState.ALL) + Number(filter.tribes.length > 0);
export const countText = (count: FilterCount | null, filter: MapFilter): string => {
  if (!filterOn(filter)) return MAP_FILTER_TEXT.off;
  if (!count) return "";
  const parts: string[] = [];
  if (outpostGroupOn(filter)) parts.push(plural(count.outposts, "outpost", "outposts"));
  if (campGroupOn(filter)) parts.push(plural(count.camps, "camp", "camps"));
  return `Matches on the map: ${parts.join(" and ")}`;
};

/** A row of pill buttons, one pressed. */
const chipRow = <T extends string>(
  label: string,
  options: { value: T; label: string }[],
  onPick: (value: T) => void,
): { row: HTMLElement; buttons: Map<T, HTMLButtonElement> } => {
  const row = el("div", "mr2-filter__chips");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  const buttons = new Map<T, HTMLButtonElement>();
  for (const option of options) {
    const chip = button("mr2-filter__chip", option.label);
    chip.addEventListener("click", () => onPick(option.value));
    buttons.set(option.value, chip);
    row.append(chip);
  }
  return { row, buttons };
};

export class MapFilterControl {
  /** The tool row's Filter button. */
  readonly toggle: HTMLButtonElement;
  /** The panel it opens; goes just after {@link toggle}. */
  readonly element: HTMLElement;

  private filter: MapFilter = NO_FILTER;
  private readonly kitButtons: Map<KitFilter, HTMLButtonElement>;
  private readonly campButtons: Map<CampState, HTMLButtonElement>;
  private readonly tribeButtons = new Map<string, HTMLButtonElement>();
  private readonly allTribes: HTMLButtonElement;
  private readonly idleToggle: HTMLButtonElement;
  private readonly idleTitle: HTMLElement;
  private readonly idleList: HTMLElement;
  private readonly count: HTMLElement;
  private readonly countNote: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private lastCount: FilterCount | null = null;

  constructor(private readonly options: MapFilterControlOptions) {
    this.element = el("section", "mr2-float mr2-filter");
    this.element.id = "mr2-filter";
    this.element.hidden = true;
    this.element.setAttribute("aria-label", MAP_FILTER_TEXT.title);

    const head = el("div", "mr2-filter__head");
    const close = button("mr2-filter__close");
    close.append(icon("close", 20, "map-icon"));
    close.setAttribute("aria-label", "Close the filter");
    close.addEventListener("click", () => this.setOpen(false));
    head.append(el("h2", "mr2-filter__title", MAP_FILTER_TEXT.title), close);

    const body = el("div", "mr2-filter__body");

    // Your outposts.
    const outposts = el("div", "mr2-filter__group");
    outposts.dataset["group"] = "outposts";
    const kit = chipRow(MAP_FILTER_TEXT.kit, KIT_OPTIONS, (value) => this.change({ kit: value }));
    this.kitButtons = kit.buttons;
    this.idleToggle = button("mr2-filter__switch");
    const helper = document.createElement("img");
    helper.src = IDLE_HELPER_URL;
    helper.alt = "";
    helper.className = "mr2-filter__helper";
    this.idleToggle.append(helper, el("span", "mr2-filter__switch-label", MAP_FILTER_TEXT.idleOnly), el("span", "mr2-filter__knob"));
    this.idleToggle.addEventListener("click", () => this.change({ idleOnly: !this.filter.idleOnly }));
    this.idleTitle = el("p", "mr2-filter__note");
    this.idleList = el("div", "mr2-filter__idle");
    this.idleList.setAttribute("role", "group");
    this.idleList.setAttribute("aria-label", "Outposts with an idle worker");
    // Idle workers first (the owner's ask), the older Starter Kit after.
    outposts.append(
      el("h3", "mr2-filter__subtitle", MAP_FILTER_TEXT.outposts),
      this.idleToggle,
      this.idleTitle,
      this.idleList,
      el("p", "mr2-filter__label", MAP_FILTER_TEXT.kit),
      kit.row,
    );

    // Monster camps.
    const camps = el("div", "mr2-filter__group");
    camps.dataset["group"] = "camps";
    const state = chipRow(MAP_FILTER_TEXT.camps, CAMP_OPTIONS, (value) => this.change({ camps: value }));
    this.campButtons = state.buttons;
    // The map's own mark for a destroyed camp, so the chip and the map say the same thing.
    const cross = el("span", "mr2-filter__x", "✕");
    cross.setAttribute("aria-hidden", "true");
    state.buttons.get(CampState.DESTROYED)?.prepend(cross);

    const tribes = el("div", "mr2-filter__chips mr2-filter__tribes");
    tribes.setAttribute("role", "group");
    tribes.setAttribute("aria-label", MAP_FILTER_TEXT.tribes);
    this.allTribes = button("mr2-filter__chip", MAP_FILTER_TEXT.allTribes);
    this.allTribes.addEventListener("click", () => this.change({ tribes: [] }));
    tribes.append(this.allTribes);
    for (const tribe of MAP_TRIBES) {
      const chip = button("mr2-filter__chip mr2-filter__tribe");
      chip.dataset["tribe"] = tribe;
      const url = tribePictureUrl(tribe);
      if (url) {
        const face = document.createElement("img");
        face.src = url;
        face.alt = "";
        face.className = "mr2-filter__face";
        chip.append(face);
      }
      chip.append(el("span", undefined, tribe));
      chip.addEventListener("click", () => this.toggleTribe(tribe));
      this.tribeButtons.set(tribe, chip);
      tribes.append(chip);
    }

    camps.append(
      el("h3", "mr2-filter__subtitle", MAP_FILTER_TEXT.camps),
      el("p", "mr2-filter__label", MAP_FILTER_TEXT.campStatus),
      state.row,
      el("p", "mr2-filter__note", MAP_FILTER_TEXT.destroyedHint),
      el("p", "mr2-filter__label", MAP_FILTER_TEXT.tribesLabel),
      tribes,
    );
    body.append(outposts, camps);

    const foot = el("div", "mr2-filter__foot");
    const words = el("div", "mr2-filter__count-words");
    this.count = el("p", "mr2-filter__count");
    this.count.setAttribute("aria-live", "polite");
    this.countNote = el("p", "mr2-filter__note", MAP_FILTER_TEXT.countNote);
    words.append(this.count, this.countNote);
    this.clear = button("mr2-filter__clear", MAP_FILTER_TEXT.clear);
    this.clear.addEventListener("click", () => this.change(NO_FILTER));
    foot.append(words, this.clear);

    this.element.append(head, body, foot);

    this.toggle = button("mr2-tool mr2-filter__toggle");
    // A badge with how many filters are on, so a dimmed map is not taken for a slow one.
    this.badge = el("span", "mr2-filter__badge");
    this.badge.setAttribute("aria-hidden", "true");
    this.toggle.append(icon("filter", 20, "map-icon"), el("span", "mr2-tool__label", MAP_FILTER_TEXT.button), this.badge);
    this.toggle.title = MAP_FILTER_TEXT.tooltip;
    this.toggle.setAttribute("aria-controls", this.element.id);
    this.toggle.setAttribute("aria-expanded", "false");
    this.toggle.addEventListener("click", () => this.setOpen(!this.open));
    document.addEventListener("pointerdown", this.dismiss, true);
    document.addEventListener("keydown", this.dismiss, true);

    this.setIdleOutposts([], 0);
    this.render();
  }

  get value(): MapFilter {
    return this.filter;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  setOpen(open: boolean): void {
    const opening = open && !this.open;
    this.element.hidden = !open;
    this.toggle.setAttribute("aria-expanded", String(open));
    if (opening) this.options.onOpen?.();
  }

  /** Sets the filter without telling the scene, for its first state. */
  setFilter(filter: MapFilter): void {
    this.filter = filter;
    this.render();
  }

  /** The own outposts whose worker is free, of `total` own outposts on the map. */
  setIdleOutposts(idle: readonly IdleOutpost[], total: number): void {
    this.idleTitle.textContent =
      total === 0
        ? "You have no outposts yet."
        : idle.length === 0
          ? `All ${plural(total, "worker", "workers")} busy.`
          : `Jump to an idle outpost (${idle.length} of ${total} workers idle):`;
    this.idleList.hidden = idle.length === 0;
    this.idleList.replaceChildren(
      ...idle.map(({ cell, label }) => {
        const jump = button("mr2-filter__jump");
        jump.title = `Centre on ${label} (${cell.col}, ${cell.row})`;
        jump.append(icon("pin", 16, "map-icon"), el("span", "mr2-filter__jump-label", label));
        jump.addEventListener("click", () => this.options.onJump(cell));
        return jump;
      }),
    );
  }

  /** How many loaded cells stay bright; null while not known. */
  setCount(count: FilterCount | null): void {
    this.lastCount = count;
    this.renderCount();
  }

  destroy(): void {
    document.removeEventListener("pointerdown", this.dismiss, true);
    document.removeEventListener("keydown", this.dismiss, true);
  }

  private toggleTribe(tribe: string): void {
    const tribes = this.filter.tribes.includes(tribe)
      ? this.filter.tribes.filter((t) => t !== tribe)
      : MAP_TRIBES.filter((t) => t === tribe || this.filter.tribes.includes(t));
    // All four picked is the same as none: back to All.
    this.change({ tribes: tribes.length === MAP_TRIBES.length ? [] : tribes });
  }

  private change(patch: Partial<MapFilter>): void {
    this.filter = { ...this.filter, ...patch };
    this.lastCount = null;
    this.render();
    this.options.onFilterChange(this.filter);
  }

  private render(): void {
    const filter = this.filter;
    for (const [value, chip] of this.kitButtons) chip.setAttribute("aria-pressed", String(value === filter.kit));
    for (const [value, chip] of this.campButtons) chip.setAttribute("aria-pressed", String(value === filter.camps));
    this.allTribes.setAttribute("aria-pressed", String(filter.tribes.length === 0));
    for (const [tribe, chip] of this.tribeButtons) chip.setAttribute("aria-pressed", String(filter.tribes.includes(tribe)));
    this.idleToggle.setAttribute("aria-pressed", String(filter.idleOnly));

    const on = filterOn(filter);
    this.clear.disabled = !on;
    // Lit while the filter dims the map, so a closed panel is not forgotten.
    this.toggle.classList.toggle("mr2-filter__toggle--active", on);
    const active = activeFilterCount(filter);
    this.badge.textContent = active > 0 ? String(active) : "";
    this.badge.hidden = active === 0;
    this.toggle.setAttribute("aria-label", on ? `Filter (${active} on)` : "Filter");
    this.renderCount();
  }

  private renderCount(): void {
    this.count.textContent = countText(this.lastCount, this.filter);
    this.countNote.hidden = !filterOn(this.filter);
  }

  /** A press outside the button and the panel, or Escape, closes the panel. */
  private readonly dismiss = (event: Event): void => {
    if (!this.open) return;
    if (event instanceof KeyboardEvent) {
      if (event.key === "Escape") this.setOpen(false);
      return;
    }
    const target = event.target;
    if (target instanceof Node && (this.element.contains(target) || this.toggle.contains(target))) return;
    this.setOpen(false);
  };
}
