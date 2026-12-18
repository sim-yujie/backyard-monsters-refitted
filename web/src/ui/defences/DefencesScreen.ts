import type { Defence } from "@/api/defences";
import { avatarOf } from "@/game/avatars";
import { DEFENCE_REFUSAL_TEXT, defenceRefusal, lootTakenOf } from "@/game/defences/defenceWatch";
import { pictureFor, playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { agoText } from "@/ui/attack/autoAttackText";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { gameIcon } from "@/ui/gameIcon";
import { whyWrap } from "@/ui/yard/whyBubble";
import { Panel } from "@/ui/Panel";
import { RESOURCE_KEYS, resourceAmount } from "@/ui/resourceIcon";
import "@/ui/styles/defences.css";
import { el } from "@/ui/dom";

/**
 * The Defences screen (issue #363, `docs/design/defence-replays.md` §8, owner
 * decision 4): the last 20 attacks other players landed on the player's Map
 * Room 2 main yard, newest first. Each row says who attacked and when, the
 * damage THAT attack did, the loot lost and the housed monsters lost, and
 * offers Watch. Watch is hidden, with the reason in grey, when the replay was
 * not kept or was fought under other battle rules than this client's.
 *
 * It docks where the mailbox does. The screen only shows and reports;
 * `DefencesDoor` fetches the list and opens a replay.
 *
 * Window roll-out batch 3 (owner, 18 Dec 2026): the junkyard kit, pictures
 * for words. Each attack a riveted plate: the attacker's picture in the
 * kit's slot, name and time, then icons and numbers: the damage done, the
 * loot lost in red with "−" (owner, 28 Oct), the housed monsters lost and a
 * white flag when they left. A replay that cannot be watched keeps a greyed
 * Watch that says why on a tap; the intro line went.
 */

export interface DefencesScreenOptions {
  /** A row's Watch was pressed. */
  readonly onWatch: (defence: Defence) => void;
  readonly onClose?: (hadFocus: boolean) => void;
  /** Unix seconds now, for "3 h ago". */
  readonly now?: () => number;
}

export const EMPTY_TEXT = "Nobody has attacked your yard yet.";
export const LOADING_TEXT = "Loading your defences…";
export const LOAD_FAILED_TEXT = "Your defences could not load. Try again.";

/**
 * A stable critter for an attacker who has not picked one and whose account
 * is gone (the list has no id for them): the default comes from the name.
 */
const nameSeed = (name: string): number => {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return hash;
};

/** "did 35% damage": the damage this attack did, not what the yard was left at (owner, §12.5). */
export const damageText = (defence: Pick<Defence, "damageDone">): string =>
  `did ${Math.max(0, Math.round(defence.damageDone))}% damage`;

/** "2 housed monsters lost", or "" for none. */
export const housedText = (lost: number): string => {
  const count = Math.max(0, Math.floor(lost));
  if (count === 0) return "";
  return count === 1 ? "1 housed monster lost" : `${count} housed monsters lost`;
};

export class DefencesScreen {
  readonly element: HTMLElement;

  private readonly options: DefencesScreenOptions;
  private readonly now: () => number;
  private readonly status: HTMLElement;
  private readonly rows: HTMLElement;
  private opened = false;
  private shown: Defence[] | null = null;
  /** Watch pressed and waiting on the replay: its id. */
  private busy: number | null = null;
  /** A replay that could not be opened after all, by id: the words shown in place of Watch. */
  private readonly refused = new Map<number, string>();

  /** Its place in the middle of the screen, one window at a time (`ui/centreWindow.ts`). */
  private readonly centre: CentreWindow;

  constructor(options: DefencesScreenOptions) {
    this.options = options;
    this.now = options.now ?? (() => Math.floor(Date.now() / 1000));

    // Not Panel's own close, which removes the element for good: the screen
    // opens and closes many times over one scene.
    // `kit`: the junkyard kit (kit.css); `win-defences`: this window's own name (a background of its own later).
    const panel = new Panel({ title: "Defences", className: "defences-screen kit win-defences", closable: false });
    this.element = panel.element;
    this.centre = centreWindow(this.element, () => this.close());
    this.element.hidden = true;
    this.element.setAttribute("role", "region");
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        this.close();
      }
    });

    const close = el("button", "btn btn--ghost btn--icon defences-screen__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close Defences");
    close.addEventListener("click", () => this.close());
    panel.titlebar.append(close);

    this.status = el("p", "defences-status");
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    this.rows = el("ul", "defences-list");
    this.rows.setAttribute("aria-label", "Attacks on your yard");
    panel.setContent(this.status, this.rows);
    this.render();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** The defences as last shown; null before the first list arrives. */
  get defences(): readonly Defence[] | null {
    return this.shown;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    this.element.hidden = false;
    this.centre.opened();
    this.element.querySelector<HTMLElement>(".defences-screen__close")?.focus();
  }

  close(): void {
    if (!this.opened) return;
    const hadFocus = this.element.contains(document.activeElement);
    this.opened = false;
    this.element.hidden = true;
    this.centre.closed();
    this.options.onClose?.(hadFocus);
  }

  /** Shows a list, newest first, as the server gave it. */
  show(defences: readonly Defence[]): void {
    this.shown = [...defences];
    this.refused.clear();
    this.busy = null;
    this.setStatus(null);
    this.render();
  }

  /** A line over the list, such as a failed load; null clears it. */
  setStatus(text: string | null): void {
    this.status.hidden = text === null;
    this.status.textContent = text ?? "";
    this.render();
  }

  /** A Watch is waiting on its replay (that row's button says so), or none is. */
  setBusy(id: number | null): void {
    this.busy = id;
    this.render();
  }

  /** The replay could not be opened after all: the row says why instead of offering Watch. */
  refuse(id: number, text: string): void {
    this.refused.set(id, text);
    this.busy = null;
    this.render();
  }

  destroy(): void {
    this.element.remove();
  }

  private render(): void {
    if (this.shown === null) {
      // Before the first list: loading, or nothing under a failed load's line.
      if (this.status.hidden) this.rows.replaceChildren(el("li", "defences-list__empty", LOADING_TEXT));
      else this.rows.replaceChildren();
      return;
    }
    if (this.shown.length === 0) {
      this.rows.replaceChildren(el("li", "defences-list__empty", EMPTY_TEXT));
      return;
    }
    const now = this.now();
    this.rows.replaceChildren(...this.shown.map((one) => this.row(one, now)));
  }

  private row(defence: Defence, now: number): HTMLElement {
    const row = el("li", "defences-row");
    row.dataset["id"] = String(defence.id);

    const picture = el("span", "defences-row__picture");
    const image = document.createElement("img");
    // Their uploaded photo when others may see it, else their critter (the same one every other list shows).
    const { attacker } = defence;
    const userid = typeof attacker.userid === "number" && attacker.userid > 0 ? attacker.userid : 0;
    showPlayerPicture(
      image,
      userid > 0
        ? playerPicture(userid, attacker.pic, attacker.photo, "small")
        : pictureFor(0, avatarOf(attacker.pic, nameSeed(attacker.name)), null, "small"),
    );
    image.decoding = "async";
    image.loading = "lazy";
    image.alt = "";
    picture.append(image);

    const main = el("div", "defences-row__main");
    const head = el("div", "defences-row__head");
    head.append(el("strong", "defences-row__name", defence.attacker.name));
    const when = el("span", "defences-row__time", agoText(now - defence.landedAt));
    when.title = new Date(defence.landedAt * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    head.append(when);

    // Icons and numbers, the words for a screen reader and a hover.
    const facts = el("div", "defences-row__facts");
    const damage = el("span", "defences-row__damage");
    const damageWords = damageText(defence);
    damage.title = damageWords;
    damage.setAttribute("aria-label", damageWords);
    damage.append(
      gameIcon("yarddamage2", { size: 24, decorative: true }),
      el("span", "defences-row__figure", `${Math.max(0, Math.round(defence.damageDone))}%`),
    );
    facts.append(damage);
    const lost = lootTakenOf(defence.loot);
    const loot = RESOURCE_KEYS.filter((key) => lost[key] > 0);
    if (loot.length > 0) {
      const taken = el("span", "defences-row__loot");
      taken.setAttribute("aria-label", "Loot lost");
      taken.title = "Loot lost";
      for (const key of loot) taken.append(resourceAmount(key, lost[key], { change: "loss", compact: true }));
      facts.append(taken);
    }
    const housed = housedText(defence.housedLost);
    if (housed) {
      const gone = el("span", "defences-row__housed");
      gone.title = housed;
      gone.setAttribute("aria-label", housed);
      gone.append(
        gameIcon("lost", { size: 24, decorative: true }),
        el("span", "defences-row__figure", String(Math.floor(defence.housedLost))),
      );
      facts.append(gone);
    }
    if (defence.left) {
      const left = el("span", "defences-row__left");
      left.title = "They left the attack";
      left.setAttribute("aria-label", "They left the attack");
      left.append(gameIcon("retreat", { size: 24, decorative: true }));
      facts.append(left);
    }
    main.append(head, facts);

    row.append(picture, main, this.action(defence));
    return row;
  }

  private action(defence: Defence): HTMLElement {
    const refusal = this.refused.get(defence.id) ?? refusalText(defence);
    if (refusal) {
      // Greyed, and a tap says why (owner, 18 Dec 2026: "Just disable if no longer valid").
      const greyed = el("button", "btn btn--primary defences-row__unavailable", "Watch");
      greyed.type = "button";
      greyed.disabled = true;
      greyed.dataset["why"] = refusal;
      greyed.setAttribute("aria-label", `Watch ${defence.attacker.name}'s attack: ${refusal}`);
      return whyWrap(greyed, "defences-row__action");
    }
    const watch = el("button", "btn btn--primary defences-row__watch", this.busy === defence.id ? "Loading…" : "Watch");
    watch.type = "button";
    watch.disabled = this.busy !== null;
    watch.setAttribute("aria-label", `Watch ${defence.attacker.name}'s attack`);
    watch.addEventListener("click", () => this.options.onWatch(defence));
    return whyWrap(watch, "defences-row__action");
  }
}

/** Why a row offers no Watch, in the owner's words, or null when it does. */
export const refusalText = (defence: Pick<Defence, "hasReplay" | "playable" | "rulesVersion">): string | null => {
  const refusal = defenceRefusal(defence);
  return refusal ? DEFENCE_REFUSAL_TEXT[refusal] : null;
};
