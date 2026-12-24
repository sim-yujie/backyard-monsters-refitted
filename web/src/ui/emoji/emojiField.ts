import type * as EmojiDataModule from "@/game/emoji/emojiData";
import type { Emoji } from "@/game/emoji/emojiData";
import { pepeOn } from "@/game/emoji/pepeSwitch";
import { CAT_CHARS, MAYBE_CAT } from "./catChars";
import type * as CatPicturesModule from "./catPictures";
import type { EmojiPicker } from "./EmojiPicker";
import type { EmojiSuggestions } from "./EmojiSuggestions";
import "@/ui/styles/emoji-field.css";

/**
 * Emojis for a box that is typed in (beta 13): the smiley button that opens
 * the picker, and suggestions while a `:code` is typed. The picker, the names
 * and the pictures are fetched the first time either is used.
 *
 * A cat shows in the box as its picture (`catPictures.ts`); `text` is what is
 * typed with the cats as their codes, and the only way to read or set the box.
 */

export interface EmojiFieldOptions {
  readonly input: HTMLInputElement | HTMLTextAreaElement;
  /** Where the picker and the suggestions are put: the window's own box, just before its form. */
  readonly host: () => { parent: HTMLElement; before: Node | null };
  /** A text, cats as codes, cut to what the box may hold; the box's own `maxLength` counts them so too. */
  readonly cut: (text: string) => string;
  /** The picker opened or closed. */
  readonly onOpen?: (open: boolean) => void;
}

/** A `:code` being typed, up to the caret: two letters or more, not after a letter or digit ("10:30"). */
const TYPING = /(?:^|[^A-Za-z0-9:]):([a-z0-9_+-]{2,})$/i;
const TYPED = /:[a-z0-9_+-]{2,}:$/i;

type Cats = typeof CatPicturesModule;
let cats: Promise<Cats> | null = null;
/** The cats' part with its font. */
const loadCats = (): Promise<Cats> => {
  cats ??= import("./catPictures")
    .then(async (loaded) => {
      await loaded.loadCatFont();
      return loaded;
    })
    .catch((error: unknown) => {
      cats = null;
      throw error;
    });
  return cats;
};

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
  private cats: Cats | null = null;
  private pictures: CatPicturesModule.CatPictures | null = null;
  /** The box's `maxLength`, for its text with the cats as codes. */
  private readonly limit: number;
  /** An input method is at work: the box is its own until it is done. */
  private composing = false;

  constructor(private readonly options: EmojiFieldOptions) {
    this.button.type = "button";
    this.button.className = "emoji-button";
    this.button.setAttribute("aria-label", "Emojis");
    this.button.title = "Emojis";
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => (this.wanted ? this.close() : void this.open()));
    const { input } = options;
    this.limit = input.maxLength;
    input.addEventListener("input", () => void this.onInput());
    input.addEventListener("compositionstart", () => (this.composing = true));
    input.addEventListener("compositionend", () => {
      this.composing = false;
      void this.onInput();
    });
    for (const event of ["copy", "cut"] as const) input.addEventListener(event, (taken) => this.onCopy(taken as ClipboardEvent));
    input.addEventListener("dragstart", (event) => {
      const taken = this.selected();
      if (taken) (event as DragEvent).dataTransfer?.setData("text/plain", taken);
    });
    input.addEventListener("blur", () => this.suggestions?.hide());
    input.addEventListener("keydown", (event) => this.onKey(event as KeyboardEvent));
  }

  get isOpen(): boolean {
    return this.picker !== null;
  }

  /** What is typed, a cat as its code. */
  get text(): string {
    return this.codesOf(this.options.input.value);
  }

  set text(text: string) {
    this.options.input.value = text;
    this.fit();
  }

  /** What to send for what was typed: `:joy:` as the emoji, once its names are here. */
  toSend(): string {
    return this.loaded ? this.loaded.data.codesToEmojis(this.text) : this.text;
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
    this.pictures?.destroy();
  }

  private codesOf(value: string): string {
    return this.cats ? this.cats.toCodes(value) : value.replace(CAT_CHARS, "");
  }

  /** Fetches the cats' part, then shows the box's cats; failed, they stay codes. */
  private async loadCats(): Promise<void> {
    if (this.cats) return;
    try {
      const loaded = await loadCats();
      if (this.destroyed || this.cats) return;
      this.cats = loaded;
      this.pictures = new loaded.CatPictures(this.options.input, () => this.fit());
      this.fit();
    } catch {
      // Tried again with the next cat.
    }
  }

  /** The box's text within its length, each cat as its picture; the caret stays by its words. */
  private fit(): void {
    const { input, cut } = this.options;
    if (!this.cats && MAYBE_CAT.test(input.value)) void this.loadCats();
    if (!this.composing) {
      const shown = (text: string): string => this.cats?.toChars(text) ?? text;
      const { value } = input;
      const next = shown(cut(this.codesOf(value)));
      if (next !== value) {
        const at = (caret: number | null): number => shown(this.codesOf(value.slice(0, caret ?? value.length))).length;
        const [start, end] = [at(input.selectionStart), at(input.selectionEnd)];
        input.value = next;
        input.setSelectionRange(start, end);
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (this.limit >= 0) input.maxLength = Math.max(input.value.length, this.limit - (this.text.length - input.value.length));
    this.pictures?.draw();
  }

  /** The chosen words with their cats as codes; null with no cat among them. */
  private selected(): string | null {
    const { input } = this.options;
    const taken = input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0);
    return taken.search(CAT_CHARS) < 0 ? null : this.codesOf(taken);
  }

  private onCopy(event: ClipboardEvent): void {
    const { input } = this.options;
    const taken = this.selected();
    if (taken === null || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", taken);
    if (event.type !== "cut" || input.readOnly || input.disabled) return;
    input.setRangeText("", input.selectionStart ?? 0, input.selectionEnd ?? 0, "start");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  private async load(): Promise<Parts | null> {
    void this.loadCats();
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
    const put = this.cats?.toChars(emoji.insert) ?? emoji.insert;
    const next = input.value.slice(0, from) + put + input.value.slice(to);
    const text = this.codesOf(next);
    if (cut(text) !== text) return;
    input.value = next;
    const caret = from + put.length;
    input.setSelectionRange(caret, caret);
    this.fit();
    void import("@/game/emoji/recentEmojis").then(({ usedEmoji }) => usedEmoji(emoji.insert));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  private async onInput(): Promise<void> {
    const { input } = this.options;
    this.fit();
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
      if (this.composing) return;
      this.suggestions?.hide();
      const turned = loaded.data.codesToEmojis(typed);
      if (turned === typed) return;
      input.value = turned + input.value.slice(typed.length);
      input.setSelectionRange(turned.length, turned.length);
      this.fit();
      input.dispatchEvent(new Event("change", { bubbles: true }));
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
