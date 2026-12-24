import { GIFT_TITLE, UNWRAP_NOW, giftLetterText } from "@/game/gift/christmasGift";
import { Popup } from "@/ui/Popup";
import { versionedArt } from "@/game/yard/retryLoad";
import "@/ui/trojan/trojanLetter.css";
import "./giftLetter.css";
import "@/ui/styles/kit-modes.css";

/**
 * The Christmas present's letter (beta 13, `docs/design/christmas-present.md`):
 * a tap on the present in build mode opens it. The Trojan letter's window with
 * the present's picture, the owner's words and one button, "Unwrap now". The
 * corner X closes it and nothing starts. The button is disabled the moment it
 * is pressed, so the server is asked once.
 */
export interface GiftLetterActions {
  /** "Unwrap now". */
  readonly onUnwrap: () => void;
  /** Closed by the X (or Escape), with nothing started. */
  readonly onClose: () => void;
}

export class GiftLetter {
  readonly popup: Popup;
  private readonly unwrap: HTMLButtonElement;

  constructor(playerName: string, tribe: string, picture: string, actions: GiftLetterActions) {
    this.popup = new Popup({
      title: GIFT_TITLE,
      className: "trojan-letter gift-letter kit win-trojan",
      onClose: actions.onClose,
    });

    const image = document.createElement("img");
    image.className = "gift-letter__picture";
    image.src = versionedArt(picture);
    image.alt = "";
    image.decoding = "async";

    const letter = document.createElement("p");
    letter.className = "trojan-letter__body gift-letter__body";
    letter.textContent = giftLetterText(playerName || "Monster Tamer", tribe);

    this.unwrap = document.createElement("button");
    this.unwrap.type = "button";
    this.unwrap.className = "btn btn--primary gift-letter__unwrap";
    this.unwrap.textContent = UNWRAP_NOW;
    this.unwrap.addEventListener("click", () => {
      this.unwrap.disabled = true;
      actions.onUnwrap();
    });

    const foot = document.createElement("div");
    foot.className = "trojan-letter__actions kit-foot";
    foot.append(this.unwrap);

    this.popup.setContent(image, letter, foot);
  }

  mount(host: HTMLElement): this {
    this.popup.mount(host);
    return this;
  }

  close(): void {
    this.popup.close();
  }
}
