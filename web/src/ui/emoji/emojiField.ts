import type * as EmojiDataModule from "@/game/emoji/emojiData";
import type { Emoji } from "@/game/emoji/emojiData";
import { pepeOn } from "@/game/emoji/pepeSwitch";
import type { EmojiPicker } from "./EmojiPicker";
import type { EmojiSuggestions } from "./EmojiSuggestions";
import "@/ui/styles/emoji-field.css";

/**
 * Emojis for a box that is typed in (beta 13): the smiley button that opens
 * the picker, and suggestions while a `:code` is typed. The picker, the names
 * and the pictures are fetched the first time either is used.
 */

export interface EmojiFieldOptions {
  readonly input: HTMLInputElement | HTMLTextAreaElement;
  /** Where the picker and the suggestions are put: the window's own box, just before its form. */
  readonly host: () => { parent: HTMLElement; before: Node | null };
  /** A text cut to what the box may hold. */
  readonly cut: (text: string) => string;
  /** The picker opened or closed. */
  readonly onOpen?: (open: boolean) => void;
}

/** A `:code` being typed, up to the caret: two letters or more, not after a letter or digit ("10:30"). */
const TYPING = /(?:^|[^A-Za-z0-9:]):([a-z0-9_+-]{2,})$/i;
const TYPED = /:[a-z0-9_+-]{2,}:$/i;

const coarsePointer = (): boolean => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

type Parts = {
  readonly data: typeof EmojiDataModule;
  readonly Picker: typeof EmojiPicker;
  readonly Suggestions: typeof EmojiSuggestions;
};
let parts: Promise<Parts> | null = null;
const loadParts = (): Promise<Parts> => {
  parts ??= Promise.all([import("@/game/emoji/emojiData"), import("./EmojiPicker"), import("./EmojiSuggestions")]).then(
    ([data, picker, suggestions]) => ({ data, Picker: picker.EmojiPicker, Suggestions: suggestions.EmojiSuggestions }),
    (error: unknown) => {
      parts = null;
      throw error;
    },
  );
  return parts;
};

export class EmojiField {
  /** The smiley, for the form. */
  readonly button = document.createElement("button");
  private loaded: Parts | null = null;
  private picker: EmojiPicker | null = null;
  private suggestions: EmojiSuggestions | null = null;
  private destroyed = false;
  private wanted = false;

  constructor(private readonly options: EmojiFieldOptions) {
    this.button.type = "button";
    this.button.className = "emoji-button";
    this.button.setAttribute("aria-label", "Emojis");
    this.button.title = "Emojis";
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => (this.wanted ? this.close() : void this.open()));
    const { input } = options;
    input.addEventListener("input", () => void this.onInput());
    input.addEventListener("blur", () => this.suggestions?.hide());
    input.addEventListener("keydown", (event) => this.onKey(event as KeyboardEvent));
  }

  get isOpen(): boolean {
    return this.picker !== null;
  }

  /** What to send for what was typed: `:joy:` as the emoji, once its names are here. */
  toSend(text: string): string {
    return this.loaded ? this.loaded.data.codesToEmojis(text) : text;
  }

  close(): void {
    this.wanted = false;
    this.suggestions?.hide();
    if (!this.picker) return;
    const hadFocus = this.picker.element.contains(document.activeElement);
    this.picker.destroy();
    this.picker = null;
    this.button.setAttribute("aria-expanded", "false");
    if (hadFocus) this.button.focus();
    this.options.onOpen?.(false);
  }

  destroy(): void {
    this.destroyed = true;
    this.close();
    this.suggestions?.element.remove();
  }

  private async load(): Promise<Parts | null> {
    try {
      this.loaded ??= await loadParts();
    } catch {
      return null;
    }
    return this.destroyed ? null : this.loaded;
  }

  private async open(): Promise<void> {
    this.wanted = true;
    const loaded = await this.load();
    if (!loaded) this.wanted = false;
    if (!loaded || !this.wanted || this.picker) return;
    this.suggestions?.hide();
    this.picker = new loaded.Picker({
      pepe: pepeOn(),
      onPick: (emoji) => {
        const { input } = this.options;
        this.insert(emoji, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length);
      },
      onClose: () => this.close(),
    });
    const { parent, before } = this.options.host();
    parent.insertBefore(this.picker.element, before);
    this.button.setAttribute("aria-expanded", "true");
    this.options.onOpen?.(true);
    if (!coarsePointer()) this.picker.focusSearch();
  }

  /** Puts an emoji in place of `[from, to)`, unless the box is full. */
  private insert(emoji: Emoji, from: number, to: number): void {
    const { input, cut } = this.options;
    const next = input.value.slice(0, from) + emoji.insert + input.value.slice(to);
    if (cut(next) !== next) return;
    input.value = next;
    const caret = from + emoji.insert.length;
    input.setSelectionRange(caret, caret);
    void import("@/game/emoji/recentEmojis").then(({ usedEmoji }) => usedEmoji(emoji.insert));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  private async onInput(): Promise<void> {
    const { input } = this.options;
    const typed = input.value.slice(0, input.selectionStart ?? input.value.length);
    const finished = TYPED.test(typed);
    if (!finished && !TYPING.test(typed)) {
      this.suggestions?.hide();
      return;
    }
    const loaded = await this.load();
    // Typed on while the names came in: the newest input event does the work.
    if (!loaded || document.activeElement !== input || typed !== input.value.slice(0, input.selectionStart ?? 0)) return;
    if (finished) {
      this.suggestions?.hide();
      const turned = loaded.data.codesToEmojis(typed);
      if (turned === typed) return;
      input.value = turned + input.value.slice(typed.length);
      input.setSelectionRange(turned.length, turned.length);
      return;
    }
    this.suggestions ??= new loaded.Suggestions((emoji) => {
      const caret = input.selectionStart ?? input.value.length;
      const start = input.value.lastIndexOf(":", caret - 1);
      if (start >= 0) this.insert(emoji, start, caret);
      this.suggestions?.hide();
      input.focus();
    });
    const { parent, before } = this.options.host();
    if (!this.suggestions.element.isConnected) parent.insertBefore(this.suggestions.element, before);
    this.suggestions.show(TYPING.exec(typed)?.[1] ?? "", pepeOn());
  }

  private onKey(event: KeyboardEvent): void {
    if (this.suggestions?.onKey(event)) event.stopImmediatePropagation();
    else if (event.key === "Escape" && this.picker) {
      event.stopImmediatePropagation();
      this.close();
    }
  }
}
