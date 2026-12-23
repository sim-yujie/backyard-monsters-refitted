import { scrollFade } from "@/ui/scrollFade";
import { CATS, PEPES, STANDARD, emojiOf, findEmojis, type Emoji } from "@/game/emoji/emojiData";
import { recentEmojis } from "@/game/emoji/recentEmojis";
import { pictureOf } from "./emojiPlace";

/**
 * The emoji picker over a chat box (beta 13): a tab per set (the ordinary
 * ones, the cats, and Pepe while the dashboard has it on), a search, what the
 * player used last on top, and for the ordinary set a row that jumps to a
 * group. A picture is asked for only when its place scrolls into sight.
 */

export interface EmojiPickerOptions {
  readonly pepe: boolean;
  readonly onPick: (emoji: Emoji) => void;
  readonly onClose: () => void;
}

type SetId = "standard" | "neocat" | "pepe";
interface Section {
  readonly label: string;
  readonly sign: string;
  readonly emojis: readonly Emoji[];
}

/** The set last looked at, for the next opening. */
let lastSet: SetId = "standard";

const NAMES: Readonly<Record<SetId, string>> = { standard: "Emoji", neocat: "Cats", pepe: "Pepe" };
const SIGNS: Readonly<Record<SetId, string>> = { standard: "😀", neocat: ":cathappy:", pepe: "" };

export class EmojiPicker {
  readonly element: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly jumps: HTMLElement;
  private readonly body: HTMLElement;
  private readonly seen: IntersectionObserver | null;
  private readonly emojis = new WeakMap<Element, Emoji>();
  private set: SetId;

  constructor(private readonly options: EmojiPickerOptions) {
    const pepe = options.pepe && PEPES.length > 0;
    this.set = lastSet === "pepe" && !pepe ? "standard" : lastSet;
    this.element = document.createElement("section");
    this.element.className = "emoji-picker";
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-label", "Emojis");

    this.tabs = document.createElement("div");
    this.tabs.className = "emoji-picker__tabs";
    this.tabs.setAttribute("role", "tablist");
    this.tabs.setAttribute("aria-label", "Emoji sets");
    for (const id of ["standard", "neocat", ...(pepe ? (["pepe"] as const) : [])] as const) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "emoji-picker__tab";
      tab.dataset["set"] = id;
      tab.setAttribute("role", "tab");
      const sign = emojiOf(id === "pepe" ? (PEPES[0]?.insert ?? "") : SIGNS[id]);
      if (sign) {
        const picture = pictureOf(sign);
        picture.alt = "";
        tab.append(picture);
      }
      const word = document.createElement("span");
      word.className = "emoji-picker__word";
      word.textContent = NAMES[id];
      tab.append(word);
      tab.title = NAMES[id];
      tab.setAttribute("aria-label", NAMES[id]);
      tab.addEventListener("click", () => this.show(id));
      this.tabs.append(tab);
    }

    this.search = document.createElement("input");
    this.search.type = "search";
    this.search.className = "emoji-picker__search";
    this.search.placeholder = "Search";
    this.search.setAttribute("aria-label", "Search emojis");
    this.search.autocomplete = "off";
    this.search.addEventListener("input", () => this.draw());

    const close = document.createElement("button");
    close.type = "button";
    close.className = "emoji-picker__close";
    close.setAttribute("aria-label", "Close emojis");
    close.textContent = "×";
    close.addEventListener("click", () => options.onClose());

    const head = document.createElement("div");
    head.className = "emoji-picker__head";
    head.append(this.tabs, this.search, close);

    this.jumps = document.createElement("div");
    this.jumps.className = "emoji-picker__jumps";
    this.body = document.createElement("div");
    this.body.className = "emoji-picker__body";
    this.body.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      const emoji = button && this.emojis.get(button);
      if (emoji) options.onPick(emoji);
    });
    scrollFade(this.body);
    this.body.addEventListener("scroll", () => this.mark(), { passive: true });
    this.element.append(head, this.jumps, this.body);
    this.element.addEventListener("keydown", (event) => this.onKey(event));

    this.seen =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (entries) => {
              for (const { isIntersecting, target } of entries) if (isIntersecting) this.fill(target);
            },
            { root: this.body, rootMargin: "80px" },
          )
        : null;
    this.show(this.set);
  }

  /** Not on a touch screen: opening must not throw the keyboard up. */
  focusSearch(): void {
    this.search.focus({ preventScroll: true });
  }

  destroy(): void {
    this.seen?.disconnect();
    this.element.remove();
  }

  private show(set: SetId): void {
    this.set = set;
    lastSet = set;
    for (const tab of this.tabs.querySelectorAll<HTMLElement>("[data-set]")) {
      tab.setAttribute("aria-selected", String(tab.dataset["set"] === set));
    }
    this.search.value = "";
    this.draw();
  }

  private sections(): Section[] {
    const query = this.search.value.trim();
    const all = this.set === "neocat" ? CATS : this.set === "pepe" ? PEPES : STANDARD.flatMap((group) => group.emojis);
    // A search looks through this set first, then the others: "angry" on the cats' tab still finds 😠.
    if (query) {
      const here = findEmojis(query, this.options.pepe, all);
      const found = findEmojis(query, this.options.pepe);
      return [{ label: "Found", sign: "", emojis: [...here, ...found.filter((emoji) => emoji.set !== this.set)].slice(0, 120) }];
    }
    const recent = recentEmojis().flatMap((insert) => {
      const emoji = emojiOf(insert);
      return emoji?.set === this.set ? [emoji] : [];
    });
    return [
      ...(recent.length ? [{ label: "Recently used", sign: "🕒", emojis: recent }] : []),
      ...(this.set === "standard" ? STANDARD : [{ label: NAMES[this.set], sign: "", emojis: all }]),
    ];
  }

  private draw(): void {
    this.seen?.disconnect();
    const sections = this.sections();
    this.jumps.hidden = sections.length < 3;
    this.jumps.replaceChildren();
    const drawn = sections.map(({ label, sign, emojis }) => {
      const section = document.createElement("div");
      section.className = "emoji-picker__group";
      const title = document.createElement("h3");
      title.className = "emoji-picker__label";
      title.textContent = label;
      const grid = document.createElement("div");
      grid.className = "emoji-picker__grid";
      grid.append(...emojis.map((emoji) => this.button(emoji)));
      section.append(title, grid);
      const signed = this.jumps.hidden ? undefined : emojiOf(sign);
      if (signed) {
        const jump = document.createElement("button");
        jump.type = "button";
        jump.className = "emoji-picker__jump";
        jump.title = label;
        jump.setAttribute("aria-label", label);
        const picture = pictureOf(signed);
        picture.alt = "";
        jump.append(picture);
        jump.addEventListener("click", () => (this.body.scrollTop = section.offsetTop - this.body.offsetTop));
        this.jumps.append(jump);
      }
      return section;
    });
    if (sections.every((section) => section.emojis.length === 0)) {
      const none = document.createElement("p");
      none.className = "emoji-picker__none";
      none.textContent = "Nothing found. Try another word.";
      this.body.replaceChildren(none);
    } else this.body.replaceChildren(...drawn);
    this.body.scrollTop = 0;
    this.body.dispatchEvent(new Event("scroll"));
    this.mark();
  }

  /** Lights the group at the top of the grid, its sign brought into a phone's sliding row. */
  private mark(): void {
    const groups = [...this.body.querySelectorAll<HTMLElement>(".emoji-picker__group")];
    const top = this.body.scrollTop + this.body.offsetTop + 8;
    // At the top nothing need be laid out yet to know: the first.
    const at = this.body.scrollTop === 0 ? 0 : groups.filter((group) => group.offsetTop <= top).length - 1;
    [...this.jumps.children].forEach((jump, index) => {
      const here = index === Math.max(at, 0);
      if (here === (jump.getAttribute("aria-current") === "true")) return;
      jump.setAttribute("aria-current", String(here));
      if (here && jump instanceof HTMLElement) {
        this.jumps.scrollLeft = jump.offsetLeft - this.jumps.offsetLeft - this.jumps.clientWidth / 2 + 22;
      }
    });
  }

  private button(emoji: Emoji): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "emoji-picker__emoji";
    button.title = emoji.code;
    button.setAttribute("aria-label", emoji.code);
    this.emojis.set(button, emoji);
    if (this.seen) this.seen.observe(button);
    else this.fill(button);
    return button;
  }

  private fill(button: Element): void {
    this.seen?.unobserve(button);
    const emoji = this.emojis.get(button);
    if (!emoji || button.childElementCount > 0) return;
    const picture = pictureOf(emoji);
    // In sight already: no second wait.
    picture.loading = "eager";
    button.append(picture);
  }

  /** Escape closes; the arrows walk the grid, and down from the search enters it. */
  private onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.options.onClose();
      return;
    }
    const buttons = [...this.body.querySelectorAll<HTMLButtonElement>(".emoji-picker__emoji")];
    if (event.target === this.search) {
      if (event.key === "Enter") {
        event.preventDefault();
        buttons[0]?.click();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        buttons[0]?.focus();
      }
      return;
    }
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const top = buttons[at]!.offsetTop;
    const left = buttons[at]!.offsetLeft;
    const next = {
      ArrowLeft: () => buttons[at - 1],
      ArrowRight: () => buttons[at + 1],
      ArrowDown: () => buttons.slice(at).find((one) => one.offsetTop > top && one.offsetLeft >= left),
      ArrowUp: () => buttons.slice(0, at).reverse().find((one) => one.offsetTop < top && one.offsetLeft <= left),
    }[event.key];
    if (!next) return;
    event.preventDefault();
    (next() ?? (event.key === "ArrowUp" ? this.search : undefined))?.focus();
  }
}
