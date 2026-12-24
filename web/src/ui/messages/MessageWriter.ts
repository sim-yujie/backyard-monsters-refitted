import { cutPreview } from "@/game/emoji/emojiText";
import { counterText, MESSAGE_LIMIT, sendable } from "@/game/mail/mailbox";
import { EmojiField } from "@/ui/emoji/emojiField";

/**
 * A message's box: the text, which grows to a few lines, the smiley and Send.
 * Enter sends, Shift and Enter starts a new line. A refusal shows over it and
 * leaves the text; the count shows only near the end.
 */

export interface MessageWriterOptions {
  readonly label: string;
  /** Read out for the box. */
  readonly name: string;
  readonly placeholder: string;
  readonly initial?: string;
  readonly onTyping?: () => void;
  /** Null once it went, or why it did not. */
  readonly send: (text: string) => Promise<string | null>;
}

export class MessageWriter {
  readonly element = document.createElement("form");
  private readonly box = document.createElement("textarea");
  private readonly button = document.createElement("button");
  private readonly refusal = document.createElement("p");
  private readonly counter = document.createElement("span");
  private readonly emojis: EmojiField;
  private sending = false;
  private destroyed = false;

  constructor(private readonly options: MessageWriterOptions) {
    this.element.className = "messages__writer";
    this.refusal.className = "messages__refusal";
    this.refusal.setAttribute("role", "alert");
    this.refusal.hidden = true;
    this.box.className = "messages__box";
    this.box.rows = 1;
    this.box.maxLength = MESSAGE_LIMIT;
    this.box.enterKeyHint = "send";
    this.box.placeholder = cutPreview(options.placeholder, 28);
    this.box.setAttribute("aria-label", options.name);
    this.counter.className = "messages__counter";
    this.button.type = "submit";
    this.button.className = "btn btn--primary messages__send";
    this.button.textContent = options.label;
    this.emojis = new EmojiField({
      input: this.box,
      host: () => ({ parent: this.element.parentElement ?? this.element, before: this.element }),
      cut: (text) => (text.length <= MESSAGE_LIMIT ? text : text.slice(0, MESSAGE_LIMIT)),
      onOpen: (open) => {
        if (open) options.onTyping?.();
      },
    });
    this.emojis.text = options.initial ?? "";
    const field = document.createElement("div");
    field.className = "messages__field-box";
    field.append(this.box, this.counter, this.emojis.button);
    this.element.append(this.refusal, field, this.button);

    for (const event of ["input", "change"]) this.box.addEventListener(event, () => this.sync());
    this.box.addEventListener("focus", () => options.onTyping?.());
    this.box.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      void this.submit();
    });
    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.submit();
    });
    this.sync();
    // Its height is known once it is on the page.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => this.sync());
  }

  /** What is typed, ready to send; null for nothing. */
  get text(): string | null {
    return sendable(this.emojis.toSend());
  }

  clear(): void {
    this.emojis.text = "";
    this.sync();
  }

  focus(): void {
    this.box.focus({ preventScroll: true });
  }

  closeEmojis(): void {
    this.emojis.close();
  }

  destroy(): void {
    this.destroyed = true;
    this.emojis.destroy();
    this.element.remove();
  }

  private sync(): void {
    this.button.disabled = this.sending || this.text === null;
    const { text } = this.emojis;
    this.counter.hidden = text.length < MESSAGE_LIMIT * 0.8;
    this.counter.textContent = counterText(text);
    this.box.style.height = "auto";
    if (this.box.scrollHeight > 0) this.box.style.height = `${this.box.scrollHeight}px`;
  }

  private async submit(): Promise<void> {
    const text = this.text;
    if (text === null || this.sending) return;
    this.sending = true;
    this.refusal.hidden = true;
    this.box.readOnly = true;
    this.sync();
    const reason = await this.options.send(text);
    if (this.destroyed) return;
    this.sending = false;
    this.box.readOnly = false;
    if (reason === null) {
      this.emojis.text = "";
      this.emojis.close();
    } else {
      this.refusal.textContent = reason;
      this.refusal.hidden = false;
    }
    this.sync();
  }
}
