import { findEmojis, type Emoji } from "@/game/emoji/emojiData";
import { pictureOf } from "./emojiPlace";

/** How many emojis a typed ":cat" offers. */
const OFFERED = 6;

/** The emojis a typed `:code` could be, over the box it is typed in: up and down choose, Enter or Tab takes. */
export class EmojiSuggestions {
  readonly element = document.createElement("div");
  private found: Emoji[] = [];
  private at = 0;

  constructor(private readonly onPick: (emoji: Emoji) => void) {
    this.element.className = "emoji-suggest";
    this.element.setAttribute("role", "listbox");
    this.element.setAttribute("aria-label", "Emojis");
    this.element.hidden = true;
    // The typing box keeps the focus (and a phone its keyboard).
    this.element.addEventListener("pointerdown", (event) => event.preventDefault());
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(query: string, pepe: boolean): void {
    this.found = findEmojis(query, pepe).slice(0, OFFERED);
    this.at = 0;
    this.element.hidden = this.found.length === 0;
    this.element.replaceChildren(
      ...this.found.map((emoji) => {
        const row = document.createElement("button");
        row.type = "button";
        row.tabIndex = -1;
        row.className = "emoji-suggest__row";
        row.setAttribute("role", "option");
        const picture = pictureOf(emoji);
        picture.alt = "";
        const code = document.createElement("span");
        code.textContent = emoji.code;
        row.append(picture, code);
        row.addEventListener("click", () => this.onPick(emoji));
        return row;
      }),
    );
    this.mark();
  }

  hide(): void {
    this.element.hidden = true;
    this.element.replaceChildren();
    this.found = [];
  }

  /** Whether the key was the list's own. */
  onKey(event: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      this.at = (this.at + (event.key === "ArrowDown" ? 1 : -1) + this.found.length) % this.found.length;
      this.mark();
    } else if (event.key === "Enter" || event.key === "Tab") this.onPick(this.found[this.at]!);
    else if (event.key === "Escape") this.hide();
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  private mark(): void {
    [...this.element.children].forEach((row, at) => row.setAttribute("aria-selected", String(at === this.at)));
  }
}
