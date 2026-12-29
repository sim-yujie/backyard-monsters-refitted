import { h, type Child } from "../admin/dom";
import { isDiscordAddress } from "../admin/discordWords";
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

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly changed: () => void,
  ) {
    this.box = draftField(desk, `${key}:reply`, h("textarea", { attrs: { id: "reply", rows: "5", "aria-describedby": "reply-how" } }), "", () => {
      this.show();
      this.changed();
    });
    this.copiedText = desk.drafts.get(`${key}:copied`) ?? null;
    this.element = h(
      "div",
      { class: "composer" },
      h("label", { attrs: { for: "reply" } }, h("strong", {}, "Your reply")),
      this.box,
      h("p", { class: "hint", attrs: { id: "reply-how" } }, "Nothing is sent from here. Copy it, open the ticket and paste it there."),
      this.foot.element,
    );
  }

  get copied(): boolean {
    return this.copiedText !== null && this.copiedText === this.box.value;
  }

  draw(url: string | null, closedAt: string | null): void {
    this.url = url;
    this.closedAt = closedAt;
    this.show();
  }

  private show(): void {
    const { url } = this;
    this.foot.show([this.box.value.trim() === "", this.copied, url, this.closedAt], (): Child[] => [
      this.closedAt ? quiet(`The ticket was closed on Discord ${when(this.closedAt)}.`) : null,
      h(
        "div",
        { class: "row" },
        btn(this.copied ? "Copied" : "Copy reply", () => void this.copy(), { look: this.copied ? "" : "primary", ...(this.copied ? { icon: "ok" as const } : {}), key: "copy", off: this.box.value.trim() === "" }),
        isDiscordAddress(url)
          ? h("a", { class: `btn${this.copied ? " primary" : ""}`, attrs: { href: url, target: "_blank", rel: "noopener noreferrer", "data-key": "open-ticket" } }, h("span", {}, "Open the ticket"), ic("out", 16))
          : quiet("The ticket is gone from Discord."),
      ),
    ]);
  }

  private async copy(): Promise<void> {
    const text = this.box.value;
    if (!(await copyText(text))) return this.desk.say("The browser did not allow copying. Select the text and copy it yourself.");
    this.copiedText = text;
    this.desk.drafts.set(`${this.key}:copied`, text);
    this.desk.say("Copied. Now open the ticket and paste it.");
    this.show();
    this.changed();
  }
}
