import { h, type Child } from "../admin/dom";
import { isDiscordAddress } from "../admin/discordWords";
import { Draft } from "./caseHelp";
import type { CaseSuggestion } from "./calls";
import { draftField, type Desk } from "./frame";
import { btn, copyText, ic, quiet, Region, when } from "./parts";

/**
 * The answer to a Discord ticket. Nothing is sent from here (owner, 29 Dec
 * 2026: no bot writes to players): the owner copies it, opens the ticket and
 * pastes it there.
 */
export class DiscordReply {
  readonly element: HTMLElement;
  /** The words as they were copied; writing on takes the "done" off. */
  private copiedText: string | null = null;
  private readonly box: HTMLTextAreaElement;
  private readonly foot = new Region(h("div", {}));
  private url: string | null = null;
  private closedAt: string | null = null;
  private readonly draft: Draft;

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly changed: () => void,
    askButton: (words: string) => HTMLButtonElement,
  ) {
    this.box = draftField(desk, `${key}:reply`, h("textarea", { attrs: { id: "reply", rows: "5", "aria-describedby": "reply-how" } }), "", () => {
      this.show();
      this.changed();
    });
    this.draft = new Draft(this.box, "Your reply", askButton, () => this.show());
    this.copiedText = desk.drafts.get(`${key}:copied`) ?? null;
    this.element = h(
      "div",
      { class: "composer" },
      this.draft.head.element,
      this.box,
      this.draft.foot.element,
      h("p", { class: "hint", attrs: { id: "reply-how" } }, "Nothing is sent from here. Copy it, open the ticket and paste it there."),
      this.foot.element,
    );
  }

  get copied(): boolean {
    return this.copiedText !== null && this.copiedText === this.box.value;
  }

  /** Claude's draft. What was copied is taken as sent: a draft from before it is not put in the box. */
  take(suggestion: CaseSuggestion | null): void {
    this.draft.take(suggestion, this.copied ? (suggestion?.askedAt ?? null) : null);
    this.show();
  }

  draw(url: string | null, closedAt: string | null): void {
    this.url = url;
    this.closedAt = closedAt;
    this.show();
  }

  private show(): void {
    const { url } = this;
    this.foot.show([this.box.value.trim() === "", this.draft.lock, this.copied, url, this.closedAt], (): Child[] => [
      this.closedAt ? quiet(`The ticket was closed on Discord ${when(this.closedAt)}.`) : null,
      h(
        "div",
        { class: "row" },
        btn(this.copied ? "Copied" : "Copy reply", () => void this.copy(), { look: this.copied ? "" : "primary", ...(this.copied ? { icon: "ok" as const } : {}), key: "copy", off: this.box.value.trim() === "" || this.draft.lock !== null }),
        isDiscordAddress(url)
          ? h("a", { class: `btn${this.copied ? " primary" : ""}`, attrs: { href: url, target: "_blank", rel: "noopener noreferrer", "data-key": "open-ticket" } }, h("span", {}, "Open the ticket"), ic("out", 16))
          : quiet("The ticket is gone from Discord."),
      ),
    ]);
  }

  private async copy(): Promise<void> {
    const text = this.box.value;
    if (this.draft.lock) return;
    if (!(await copyText(text))) return this.desk.say("The browser did not allow copying. Select the text and copy it yourself.");
    this.copiedText = text;
    // An unchanged draft is not kept as typed text, so keep it with the "copied" mark.
    this.desk.drafts.set(`${this.key}:reply`, text);
    this.desk.drafts.set(`${this.key}:copied`, text);
    this.desk.say("Copied. Now open the ticket and paste it.");
    this.show();
    this.changed();
  }
}
