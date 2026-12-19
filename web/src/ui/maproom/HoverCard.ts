import { CellType, isFogCell, isPlayerCell, isWaterCell, type MapCell } from "@/api/types";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { cellsText, type ReachAnswer } from "@/game/maproom/attackRange";
import { TRIBE_COLOURS, relationOf } from "@/game/maproom/cellVisuals";
import { RELATION_LOOK, cssHex } from "@/game/maproom/relationLook";
import { tribePictureUrl } from "@/game/maproom/tribeAvatars";
import { el, icon } from "@/ui/maproom1/icons";
import { friendMarkOf, type FriendMark } from "@/game/friends/friendMarks";
import { friendBadge } from "@/ui/friends/friendBadge";

/**
 * The card that names a cell under the pointer (#176, R-MR2-Map-A): the map
 * itself carries no names, so hovering a camp or a yard shows its picture,
 * "Legionnaire camp · Level 34", and how it stands against the player's range
 * ("In range · 3 cells away · click for more", or "Out of range · 2 cells too
 * far", R-MR2-Range).
 *
 * A view only, placed in screen pixels by the scene. Pointer devices only: on
 * a touch screen a tap opens the cell panel, which says all of this and more.
 */

export interface HoverCardContent {
  /** The tribe's portrait, or the owner's photo or critter. */
  readonly picture: string | null;
  /** Set when `picture` is the owner's uploaded photo: their critter, for when it will not load. */
  readonly critter?: string;
  /** The picture's ring: the tribe's colour, or the accent for the player's own. */
  readonly ring: string | null;
  readonly title: string;
  readonly detail: string;
  /** The detail is a warning: out of range. */
  readonly warn: boolean;
  /** The owner is the player's friend (beta 7): the friend marker before the title. Absent for everyone else. */
  readonly friend?: NonNullable<FriendMark>;
}

/** Gap between the hovered cell's edge and the card, in screen pixels. */
const GAP = 10;

export class HoverCard {
  readonly element: HTMLElement;

  private readonly picture: HTMLElement;
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly detailText: HTMLElement;

  constructor() {
    this.element = el("div", "mr2-float mr2-hover kit win-maproom");
    this.element.setAttribute("role", "tooltip");
    this.element.hidden = true;
    this.picture = el("span", "mr2-hover__picture");
    this.title = el("span", "mr2-hover__title");
    this.detailText = el("span");
    this.detail = el("span", "mr2-hover__detail");
    this.detail.append(icon("range", 14, "map-icon mr2-hover__icon"), this.detailText);
    const text = el("span", "mr2-hover__text");
    text.append(this.title, this.detail);
    this.element.append(this.picture, text);
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /**
   * Shows the card beside a cell: to its right, or to its left when that
   * would run off the screen. `left`/`right` are the cell's screen edges and
   * `middle` its centre line.
   */
  show(content: HoverCardContent, at: { left: number; right: number; middle: number }): void {
    this.title.replaceChildren();
    const badge = friendBadge(content.friend ?? null, 16, "mr2-hover__friend");
    if (badge) this.title.append(badge, " ");
    this.title.append(content.title);
    this.detailText.textContent = content.detail;
    this.detail.classList.toggle("mr2-hover__detail--warn", content.warn);
    this.picture.hidden = content.picture === null;
    this.picture.replaceChildren();
    if (content.picture) {
      const image = document.createElement("img");
      image.alt = "";
      if (content.critter === undefined) image.src = content.picture;
      else showPlayerPicture(image, { src: content.picture, photo: true, critter: content.critter });
      this.picture.append(image);
    }
    if (content.ring) this.picture.style.setProperty("--ring", content.ring);
    else this.picture.style.removeProperty("--ring");

    this.element.hidden = false;
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const room = this.element.parentElement?.clientWidth ?? window.innerWidth;
    const x = at.right + GAP + width <= room ? at.right + GAP : Math.max(0, at.left - GAP - width);
    this.element.style.transform = `translate(${Math.round(x)}px, ${Math.round(at.middle - height / 2)}px)`;
  }

  hide(): void {
    this.element.hidden = true;
  }

  destroy(): void {
    this.element.remove();
  }
}

/** A camp's or a yard's name and level as the card titles it. */
export const hoverTitle = (payload: MapCell): string | null => {
  if (isWaterCell(payload) || isFogCell(payload)) return null;
  if (!isPlayerCell(payload)) return `${payload.n} camp · Level ${payload.l}`;
  const outpost = payload.b === CellType.OUTPOST;
  const name = payload.mine === 1 ? (outpost ? "Your outpost" : "Your yard") : payload.n;
  return `${name} · Level ${payload.l}`;
};

/**
 * What the card says about a cell, or null for water and a zone still loading.
 * `reach` is how the cell stands against the player's range (`attackRange.ts`).
 */
export const hoverContentFor = (
  payload: MapCell | undefined,
  reach: ReachAnswer,
): HoverCardContent | null => {
  if (!payload || isWaterCell(payload) || isFogCell(payload)) return null;
  const title = hoverTitle(payload);
  if (!title) return null;

  let picture: string | null;
  let critter: string | undefined;
  let ring: string | null;
  if (isPlayerCell(payload)) {
    const shown = playerPicture(payload.uid, payload.pic_square, payload.photo, "small");
    picture = shown.src;
    if (shown.photo) critter = shown.critter;
    ring = payload.mine === 1 ? "var(--colour-accent)" : null;
  } else {
    picture = tribePictureUrl(payload.n);
    const colour = TRIBE_COLOURS[payload.n];
    ring = colour === undefined ? null : `#${colour.toString(16).padStart(6, "0")}`;
  }

  const mine = isPlayerCell(payload) && payload.mine === 1;
  const mark =
    isPlayerCell(payload) && !mine ? friendMarkOf(payload.uid, { friend: payload.fr === 1, pinned: payload.fp === 1 }) : null;
  const friend = mark ? { friend: mark } : {};
  // Someone else's picture wears their border's colour (owner, 8 Nov 2026): friend green, pinned
  // friend light mint, hostile red; a neutral player's stays plain, as the map's quiet grey line.
  if (isPlayerCell(payload) && !mine) {
    const relation = relationOf(payload, null, mark ?? "none");
    if (relation === "pinned" || relation === "friend" || relation === "hostile") ring = cssHex(RELATION_LOOK[relation].colour);
  }
  // The owner's critter rides along with their photo, for when it will not load.
  const art = critter === undefined ? { picture } : { picture, critter };
  if (mine || !reach.source) {
    return { ...art, ring, title, detail: "Click for more", warn: false, ...friend };
  }
  if (!reach.inRange) {
    return {
      ...art,
      ring,
      title,
      detail: `Out of range · ${cellsText(reach.steps)} too far`,
      warn: true,
      ...friend,
    };
  }
  return {
    ...art,
    ring,
    title,
    detail: `In range · ${cellsText(reach.steps)} away · click for more`,
    warn: false,
    ...friend,
  };
};
