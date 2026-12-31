import { tutTarget, TutTarget } from "@/game/guide/targets";
import { button, el, icon } from "@/ui/maproom1/icons";
import type { NavPanel } from "./NavPanel";

/**
 * "Find" (#176, R-MR2-Map-A): one button in the corner where the Navigate
 * panel used to stand open. It opens that panel — go to X and Y, home and
 * outposts, the bookmarks, the minimap — and closes it again, so the map is
 * clear until the player wants to go somewhere. The coordinate jump came back
 * on 31 Dec 2026 (owner; `CoordSearch.ts`): it reveals nothing, land the
 * player cannot see stays under the fog. There is still no view of the whole
 * world (issue #332).
 */

export class FindControl {
  readonly element: HTMLElement;

  private readonly toggle: HTMLButtonElement;
  private readonly sheet: HTMLElement;
  private open = false;
  /** Watches the chat's bar while the panel is open: it grows with its lines (report 136). */
  private chatWatch: ResizeObserver | null = null;

  constructor(
    private readonly nav: NavPanel,
    private readonly onOpenChange: (open: boolean) => void = () => {},
  ) {
    this.element = el("div", "mr2-find");
    tutTarget(this.element, TutTarget.MR2_FIND);

    this.toggle = button("mr2-tool mr2-find__button kit win-maproom");
    this.toggle.setAttribute("aria-expanded", "false");
    this.toggle.setAttribute("aria-label", "Find a place: X and Y, bookmarks, outposts");
    this.toggle.append(
      icon("search", 20, "map-icon"),
      el("span", "mr2-tool__label", "Find"),
      el("span", "mr2-find__hint", "bookmarks, outposts"),
      el("span", "mr2-find__phone-label", "Find a place"),
    );
    this.toggle.addEventListener("click", () => this.setOpen(!this.open));

    const close = button("btn btn--ghost btn--icon");
    close.setAttribute("aria-label", "Close");
    close.append(icon("close", 16, "map-icon"));
    close.addEventListener("click", () => {
      this.setOpen(false);
      this.toggle.focus();
    });
    nav.titlebar.append(close);

    this.sheet = el("div", "mr2-find__sheet");
    this.sheet.id = `find-sheet-${Math.random().toString(36).slice(2, 8)}`;
    this.toggle.setAttribute("aria-controls", this.sheet.id);
    this.sheet.hidden = true;
    nav.mount(this.sheet);
    this.sheet.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.setOpen(false);
      this.toggle.focus();
    });

    this.element.append(this.sheet, this.toggle);
  }

  get isOpen(): boolean {
    return this.open;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    this.sheet.hidden = !open;
    this.toggle.setAttribute("aria-expanded", String(open));
    this.element.classList.toggle("mr2-find--open", open);
    this.watchChat(open);
    this.onOpenChange(open);
  }

  /** Keeps the open panel above the map's folded chat, which stands over the button on a PC and a tablet (maproom.css). */
  private watchChat(open: boolean): void {
    this.chatWatch?.disconnect();
    this.chatWatch = null;
    if (!open) return;
    const chat = this.element.closest(".overlay__layer")?.querySelector(":scope > .chat-box--map") ?? null;
    const lift = (): void => {
      const bar = chat && !chat.classList.contains("chat-box--open") ? chat.getBoundingClientRect() : null;
      const taken = bar && bar.height > 0 ? this.toggle.getBoundingClientRect().top - bar.top : 0;
      this.sheet.style.setProperty("--find-chat-lift", `${Math.max(0, Math.ceil(taken))}px`);
    };
    lift();
    if (!chat || typeof ResizeObserver !== "function") return;
    this.chatWatch = new ResizeObserver(lift);
    this.chatWatch.observe(chat);
  }

  destroy(): void {
    this.watchChat(false);
    this.nav.destroy();
    this.element.remove();
  }
}
