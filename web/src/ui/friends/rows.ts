import { playerPicture, showPlayerPicture, type PhotoVersion } from "@/game/playerPicture";
import { levelLabel } from "@/game/friends/friendText";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { onlineDot } from "@/ui/onlineDot";
import { openProfile } from "@/ui/profile/ProfileDialog";
import { spokenText } from "@/ui/resourceIcon";
import { whyArea } from "@/ui/yard/whyBubble";

/**
 * The pieces every Friends tab builds its rows from (issue #370): a row
 * with the player's critter, name and level, a line under them, and buttons
 * on the right; a section heading; a status line. `friends.css` styles them.
 */

export const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** A row's button with words; `primary` for the one thing to do, `danger` to confirm a removal. */
export const button = (
  label: string,
  onClick: () => void,
  kind: "primary" | "outline" | "ghost" | "danger" = "outline",
): HTMLButtonElement => {
  const node = make("button", `btn btn--${kind} friends-row__action`, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

/** Who a row is about. */
export interface RowPlayer {
  readonly userid: number;
  readonly username: string;
  readonly pic: string | null;
  /** Their uploaded photo's upload number; absent for the critter. */
  readonly photo?: PhotoVersion;
  readonly level: number;
}

/** A corner mark on a row's critter, as the friends bar wears them. */
export type RowBadge = "wrench" | "gift";

const BADGE_TEXT: Readonly<Record<RowBadge, { readonly icon: string; readonly title: string }>> = {
  wrench: { icon: "🔧", title: "Can help today" },
  gift: { icon: "🎁", title: "No gift sent today" },
};

/**
 * One player's row: critter, name (with the green dot when `online`),
 * "Level 12" (with last seen after it on the Friends tab), an optional line under them, and the actions.
 * `badges` puts the bar's wrench and gift marks on the critter. `data-userid`
 * lets a test find it.
 */
export const playerRow = (
  player: RowPlayer,
  options: {
    readonly online?: boolean;
    readonly note?: string;
    readonly noteClass?: string;
    readonly actions?: readonly HTMLElement[];
    readonly badges?: readonly RowBadge[];
    /** Small marks on the level line, after the level (a friend's other world, last seen). */
    readonly marks?: readonly HTMLElement[];
    /** Fade the face (last seen over a month). */
    readonly dimFace?: boolean;
  } = {},
): HTMLLIElement => {
  const row = make("li", "friends-row");
  row.dataset["userid"] = String(player.userid);

  const face = make("img", "friends-row__face");
  showPlayerPicture(face, playerPicture(player.userid, player.pic, player.photo, "small"));
  face.alt = "";
  face.decoding = "async";
  face.loading = "lazy";
  // Tapping the face opens their profile (beta 7).
  const faceBox = make("button", "friends-row__face-box friends-row__face-button");
  faceBox.type = "button";
  faceBox.title = "Profile";
  faceBox.setAttribute("aria-label", `${player.username}: profile`);
  faceBox.addEventListener("click", () => void openProfile({ container: modalLayer(), userid: player.userid }));
  faceBox.append(face);
  if (options.dimFace) face.classList.add("seen-dim");
  for (const kind of options.badges ?? []) {
    const { icon, title } = BADGE_TEXT[kind];
    const badge = make("span", `friends-row__badge friends-row__badge--${kind}`, icon);
    badge.title = title;
    badge.setAttribute("aria-label", title);
    faceBox.append(badge);
  }

  const words = make("div", "friends-row__text");
  const top = make("span", "friends-row__top");
  top.append(make("span", "friends-row__name", player.username));
  if (options.online) top.append(onlineDot());
  words.append(top);
  const level = levelLabel(player.level);
  const meta = make("span", "friends-row__meta");
  if (level) meta.append(make("span", "friends-row__level", level));
  meta.append(...(options.marks ?? []));
  if (options.note) meta.append(make("span", `friends-row__note ${options.noteClass ?? ""}`.trim(), options.note));
  if (meta.childElementCount > 0) words.append(meta);

  // A greyed button (a gift sent today, Accept while busy...) says why on a tap (whyBubble.ts).
  const actions = whyArea(make("div", "friends-row__actions"));
  actions.append(...(options.actions ?? []));
  row.append(faceBox, words, actions);
  return row;
};

/** A section's heading and its list. */
export const section = (title: string, rows: readonly HTMLElement[], empty: string): HTMLElement => {
  const wrapper = make("section", "friends-section");
  wrapper.append(make("h3", "friends-section__title", title));
  if (rows.length === 0) {
    wrapper.append(make("p", "friends-section__empty", empty));
  } else {
    const listNode = make("ul", "friends-list");
    listNode.append(...rows);
    wrapper.append(listNode);
  }
  return wrapper;
};

/**
 * Makes a held Enter press nothing inside `element`. A window opened with
 * Enter gets the key's repeats while it is still down, and a repeat presses
 * whichever button the new window focused: a gift could go before the player
 * has seen the choice. A fresh press still works.
 */
export const ignoreHeldEnter = (element: HTMLElement): void => {
  element.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  });
};

/** A tab's status line: loading, a refusal, a thank-you. Hidden while empty. */
export class StatusLine {
  readonly element: HTMLElement;

  constructor() {
    this.element = make("p", "friends-status");
    this.element.setAttribute("role", "status");
    this.element.hidden = true;
  }

  /** The line as a screen reader says it: a resource icon reads as its name. */
  get text(): string {
    return this.element.hidden ? "" : spokenText(this.element);
  }

  /**
   * Shows a line, words or nodes ("Sent to Bob · [twig] 1,000"); `error`
   * colours it as a refusal. Null hides it.
   */
  set(text: string | Node | null, kind: "info" | "error" = "info"): void {
    this.element.hidden = text === null;
    this.element.replaceChildren(text ?? "");
    this.element.classList.toggle("friends-status--error", kind === "error" && text !== null);
  }
}

/** What every tab offers the screen. */
export interface FriendsTabView {
  readonly element: HTMLElement;
  /** The tab came forward: fetch fresh. */
  show(): Promise<void>;
  destroy(): void;
}
