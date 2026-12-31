import type { Bookmark } from "@/api/bookmarks";
import { devStats } from "@/app/devDetails";
import { onOutpostLabels } from "@/game/yard/outpostLabels";
import { outpostShortTitle, pinnedFirst, type OwnOutpost } from "@/game/yard/ownYards";
import { Panel } from "@/ui/Panel";
import { CoordSearch } from "./CoordSearch";

/**
 * Navigation: home, bookmarks and a manual refresh. Beside Home, one button
 * per own outpost centres on it (outposts WP5), so Home reaches any of the
 * player's yards. Since the calm map (#176) it opens from the Find button
 * (`FindControl`) instead of sitting on the map.
 *
 * At the top, go to X and Y (`CoordSearch.ts`; owner, 31 Dec 2026): players
 * get coordinates from cards, chat and each other. There is no "pull back to
 * the whole world" (issue #332): fog of war means most of it is nothing the
 * player can see.
 *
 * A view only. It holds no bookmark state and does no network work — it reports
 * intent and is told what to display, so the save-and-roll-back rules live in
 * one place (game/maproom/Bookmarks.ts) instead of being split across the DOM.
 */

export interface NavPanelOptions {
  onHome: () => void;
  /** Still used directly by the outpost buttons below, and by the minimap's/bookmarks' jump on `MapRoomUi`. */
  onJump: (x: number, y: number) => void;
  /** Go at the top: the cell the player typed, always inside the world. */
  onGoTo: (x: number, y: number) => void;
  onRefresh: () => void;
  onBookmarkJump: (bookmark: Bookmark) => void;
  onBookmarkAdd: (name: string) => void;
  onBookmarkRemove: (index: number) => void;
}

export class NavPanel {
  readonly element: HTMLElement;

  private readonly panel: Panel;
  private readonly coords: CoordSearch;
  private readonly nameInput: HTMLInputElement;
  private readonly addButton: HTMLButtonElement;
  /** Why the selected cell cannot be bookmarked, if it cannot (full, already saved). */
  private refusal: string | undefined;
  private readonly list: HTMLUListElement;
  /** One button per own outpost; hidden while there are none. */
  private readonly outposts: HTMLElement;
  /** The outposts last given, redrawn when a rename or pin changes their names or order. */
  private shownOutposts: readonly OwnOutpost[] = [];
  private readonly stopLabels: () => void;
  private readonly status: HTMLElement;
  private readonly options: NavPanelOptions;

  constructor(options: NavPanelOptions) {
    this.options = options;
    // A rename or pin (the yard card, the yard switcher) shows here at once,
    // not only after the next yard load (tester, 9 Nov).
    this.stopLabels = onOutpostLabels(() => this.drawOutposts());
    // `kit win-maproom`: the junkyard kit (kit.css, maproom.css; owner 18 Dec 2026).
    this.panel = new Panel({ title: "Find a place", closable: false, className: "map-panel kit win-maproom" });
    this.element = this.panel.element;

    this.coords = new CoordSearch(options.onGoTo);

    const actions = document.createElement("div");
    actions.className = "map-row";
    actions.append(
      button("Home", "Centre on your main yard", options.onHome),
      button("Refresh", "Refetch every visible zone now", options.onRefresh),
    );

    this.outposts = document.createElement("div");
    this.outposts.className = "map-outposts";
    this.outposts.setAttribute("role", "group");
    this.outposts.setAttribute("aria-label", "Your outposts");
    this.outposts.hidden = true;

    const add = document.createElement("form");
    add.className = "map-row";
    this.nameInput = document.createElement("input");
    this.nameInput.className = "map-coord-input";
    this.nameInput.maxLength = 20;
    this.nameInput.placeholder = "Bookmark name";
    this.nameInput.setAttribute("aria-label", "Bookmark name");
    this.addButton = document.createElement("button");
    this.addButton.type = "submit";
    this.addButton.className = "btn";
    this.addButton.textContent = "Add";
    this.addButton.disabled = true;
    add.append(this.nameInput, this.addButton);
    this.nameInput.addEventListener("input", () => this.refreshAdd());
    add.addEventListener("submit", (event) => {
      event.preventDefault();
      options.onBookmarkAdd(this.nameInput.value);
      this.nameInput.value = "";
      this.refreshAdd();
    });

    this.list = document.createElement("ul");
    this.list.className = "bookmark-list";

    this.status = document.createElement("p");
    this.status.className = "map-status";
    // The frame and zone counts are for whoever is building the map (#176),
    // behind their own opt-in switch (`devStats`, beta 6).
    this.status.hidden = !devStats();

    this.panel.setContent(this.coords.element, actions, this.outposts, this.list, add, this.status);
  }

  /** The title bar, for the Find panel's own close button. */
  get titlebar(): HTMLElement {
    return this.panel.titlebar;
  }

  /** Puts something under the X and Y boxes, over everything else: the world map. */
  prepend(node: Node): void {
    this.coords.element.after(node);
  }

  /**
   * Names what the add button would bookmark: the selected cell, or the middle
   * of the view when none is selected. It stays off for an empty name.
   */
  setBookmarkTarget(cell: { col: number; row: number } | null, reason?: string): void {
    this.refusal = reason;
    this.addButton.title =
      reason ?? (cell ? `Bookmark ${cell.col}, ${cell.row}` : "Bookmark the middle of the view");
    this.nameInput.placeholder = cell ? `Name for ${cell.col}, ${cell.row}` : "Bookmark name";
    this.refreshAdd();
  }

  private refreshAdd(): void {
    this.addButton.disabled = this.refusal !== undefined || this.nameInput.value.trim() === "";
  }

  setBookmarks(bookmarks: readonly Bookmark[]): void {
    this.list.replaceChildren();

    if (bookmarks.length === 0) {
      const empty = document.createElement("li");
      empty.className = "u-muted";
      empty.style.fontSize = "var(--text-sm)";
      empty.textContent = "No bookmarks yet.";
      this.list.append(empty);
      return;
    }

    bookmarks.forEach((bookmark, index) => {
      const item = document.createElement("li");
      item.className = "bookmark";

      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "btn btn--ghost bookmark__jump";
      jump.title = `Jump to ${bookmark.x}, ${bookmark.y}`;
      const label = document.createElement("span");
      label.textContent = `${bookmark.name} `;
      const coords = document.createElement("span");
      coords.className = "bookmark__coords";
      coords.textContent = `${bookmark.x},${bookmark.y}`;
      jump.append(label, coords);
      jump.addEventListener("click", () => this.options.onBookmarkJump(bookmark));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn--ghost btn--icon";
      remove.textContent = "×";
      remove.title = `Remove ${bookmark.name}`;
      remove.setAttribute("aria-label", `Remove bookmark ${bookmark.name}`);
      remove.addEventListener("click", () => this.options.onBookmarkRemove(index));

      item.append(jump, remove);
      this.list.append(item);
    });
  }

  /**
   * The player's outposts, each a button that centres on it, in the yard
   * list's order (pinned first, beta 7). One line each, as in the list: the
   * outpost's name, or "240, 209" when it has none; a long name is cut with
   * "…" and shows in full on hover.
   */
  setOutposts(outposts: readonly OwnOutpost[]): void {
    this.shownOutposts = outposts;
    this.drawOutposts();
  }

  private drawOutposts(): void {
    const outposts = this.shownOutposts;
    this.outposts.hidden = outposts.length === 0;
    this.outposts.replaceChildren(
      ...pinnedFirst(outposts).map(({ baseid, cell }) => {
        const label = outpostShortTitle(baseid, cell);
        const where = `${cell.col}, ${cell.row}`;
        const jump = button(
          label,
          label === where
            ? `Centre on your outpost at ${where}`
            : `Centre on ${label} (${where})`,
          () => this.options.onJump(cell.col, cell.row),
        );
        jump.classList.add("map-outpost");
        // The words in their own box, so a long name is cut with "…".
        const words = document.createElement("span");
        words.className = "map-outpost__label";
        words.textContent = label;
        jump.replaceChildren(words);
        return jump;
      }),
    );
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  destroy(): void {
    this.stopLabels();
    this.panel.close();
  }
}

const button = (label: string, title: string, onClick: () => void): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "btn";
  element.textContent = label;
  element.title = title;
  element.addEventListener("click", onClick);
  return element;
};
