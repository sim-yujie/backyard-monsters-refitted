/**
 * The "immune" pop over a champion that shrugged something off (the champion
 * pentagon, owner 1 Dec 2026; the engine's `immune` visual event,
 * `champions.ts` `immuneTo`): Drull with Obsidian Hide against a burn, a chill
 * or frostbite, Korath with his Burn power against a chill or frostbite,
 * Krampus against Gorgo's Ground Slam.
 *
 * PLACEHOLDER look, the same in Classic and Modern, until the painted pops
 * come (art helper champ-immune-art): the effect's own status sticker
 * (`public/status-icons/`) struck through with a red bar, at the left end of
 * the champion's health bar (clear of the damage numbers, which rise from its
 * middle), drifting up a little as it fades. `ImmunePopArt` is where the painted
 * pictures plug in, one per effect and look.
 *
 * The engine sends one event every time something is blocked (a frost aura
 * looks round every 30 ticks), so the pops keep their own pace: one per
 * champion per effect every {@link IMMUNE_POP_GAP} ticks. Two different
 * effects blocked together sit side by side, the second further left. Drawing only; nothing here
 * reaches the battle.
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { ImmuneTo } from "@/game/combat/rules";
import { TICKS_PER_SECOND } from "@/game/combat/rules";
import { StatusIconTextures, type StatusIcon } from "./statusIcons";

/** The status sticker each blocked effect shows, struck through. */
export const IMMUNE_POP_ICON: Readonly<Record<ImmuneTo, StatusIcon>> = {
  burn: { id: "burning", label: "Burning" },
  chill: { id: "slowed", label: "Slowed" },
  frostbite: { id: "frozen", label: "Frostbite" },
  stun: { id: "stunned", label: "Stunned" },
};

/** Ticks before the same champion pops for the same effect again: 2 s. */
export const IMMUNE_POP_GAP = 2 * TICKS_PER_SECOND;
/** How long a pop shows: 0.9 s. */
export const IMMUNE_POP_LIFE = Math.round(0.9 * TICKS_PER_SECOND);
/** The sticker's size in world px (a creep's status icons are 12). */
export const IMMUNE_POP_SIZE = 22;
/** How far a pop rises over its life, world px. */
const RISE = 8;
/** The gap between a pop and the bar's end, or the pop beside it, world px. */
const GAP = 3;

/** Whether a pop is due: none yet for this champion and effect, or the last one {@link IMMUNE_POP_GAP} ago. */
export const immunePopDue = (last: number | undefined, tick: number): boolean =>
  last === undefined || tick - last >= IMMUNE_POP_GAP;

/** Its opacity `age` ticks into its life: in fast, held, out over the last third. */
export const immunePopAlpha = (age: number): number => {
  if (age < 0 || age >= IMMUNE_POP_LIFE) return 0;
  const fadeFrom = (IMMUNE_POP_LIFE * 2) / 3;
  if (age < 6) return age / 6;
  if (age < fadeFrom) return 1;
  return 1 - (age - fadeFrom) / (IMMUNE_POP_LIFE - fadeFrom);
};

/** Where a champion's health bar is drawn: its left end and its middle line, world px. */
export interface PopAnchor {
  readonly x: number;
  readonly y: number;
}

/** The painted pop for an effect in a look, or null for the placeholder. */
export type ImmunePopArt = (what: ImmuneTo, classic: boolean) => Texture | null;

interface Pop {
  readonly creepId: number;
  readonly what: ImmuneTo;
  readonly born: number;
  readonly slot: number;
  readonly root: Container;
  readonly sticker: Sprite;
  readonly strike: Graphics | null;
  /** Where it was made, for a champion no longer drawn. */
  at: PopAnchor;
}

/** The red bar across a sticker `size` wide, centred on 0,0, with a dark rim so it reads on any ground. */
const strikeThrough = (size: number): Graphics => {
  const half = size * 0.48;
  const bar = new Graphics();
  bar.moveTo(-half, half).lineTo(half, -half).stroke({ width: 5, color: 0x2a0505, alpha: 0.9, cap: "round" });
  bar.moveTo(-half, half).lineTo(half, -half).stroke({ width: 3, color: 0xff3b30, cap: "round" });
  return bar;
};

export class ImmunePops {
  readonly root = new Container();
  private readonly last = new Map<string, number>();
  private readonly pops: Pop[] = [];

  constructor(
    private readonly anchor: (creepId: number) => PopAnchor | null,
    private readonly classic: boolean,
    private readonly art: ImmunePopArt = () => null,
    private readonly textures: StatusIconTextures = new StatusIconTextures(),
  ) {
    this.root.eventMode = "none";
  }

  /** The pops showing now, oldest first; for tests. */
  get shown(): { creepId: number; what: ImmuneTo }[] {
    return this.pops.map(({ creepId, what }) => ({ creepId, what }));
  }

  /**
   * A champion shrugged `what` off on `tick`: a pop over it, unless it popped
   * for the same not long ago. `fallback` is where to put it when the
   * champion is not drawn. True when it shows.
   */
  pop(tick: number, creepId: number, what: ImmuneTo, fallback: PopAnchor): boolean {
    const key = `${creepId}:${what}`;
    if (!immunePopDue(this.last.get(key), tick)) return false;
    this.last.set(key, tick);
    const taken = new Set(this.pops.filter((one) => one.creepId === creepId).map((one) => one.slot));
    let slot = 0;
    while (taken.has(slot)) slot += 1;
    const painted = this.art(what, this.classic);
    const sticker = new Sprite(painted ?? this.textures.get(IMMUNE_POP_ICON[what]) ?? Texture.EMPTY);
    sticker.anchor.set(0.5);
    sticker.width = IMMUNE_POP_SIZE;
    sticker.height = IMMUNE_POP_SIZE;
    const root = new Container();
    root.addChild(sticker);
    // The painted pop draws its own strike; the placeholder gets a red bar.
    const strike = painted ? null : strikeThrough(IMMUNE_POP_SIZE);
    if (strike) root.addChild(strike);
    root.alpha = 0;
    this.root.addChild(root);
    this.pops.push({ creepId, what, born: tick, slot, root, sticker, strike, at: this.anchor(creepId) ?? fallback });
    return true;
  }

  /** Moves every pop with its champion, rises and fades it; drops the spent ones. */
  update(tick: number): void {
    for (let index = this.pops.length - 1; index >= 0; index -= 1) {
      const pop = this.pops[index]!;
      const age = tick - pop.born;
      const alpha = immunePopAlpha(age);
      if (age >= IMMUNE_POP_LIFE) {
        pop.root.destroy({ children: true });
        this.pops.splice(index, 1);
        continue;
      }
      pop.at = this.anchor(pop.creepId) ?? pop.at;
      // A sticker still on its way shows once it is in.
      if (pop.sticker.texture === Texture.EMPTY) {
        const ready = this.art(pop.what, this.classic) ?? this.textures.get(IMMUNE_POP_ICON[pop.what]);
        if (ready && pop.sticker.texture !== ready) {
          pop.sticker.texture = ready;
          pop.sticker.width = IMMUNE_POP_SIZE;
          pop.sticker.height = IMMUNE_POP_SIZE;
        }
      }
      // Left of the bar, a second effect further left.
      const rise = Math.min(1, Math.max(0, age / IMMUNE_POP_LIFE)) * RISE;
      pop.root.position.set(
        Math.round(pop.at.x - GAP - IMMUNE_POP_SIZE / 2 - pop.slot * (IMMUNE_POP_SIZE + GAP)),
        Math.round(pop.at.y - rise),
      );
      pop.root.alpha = alpha;
    }
  }

  /** Every pop off at once (the layer is torn down or the battle restarts). */
  clear(): void {
    for (const pop of this.pops) pop.root.destroy({ children: true });
    this.pops.length = 0;
    this.last.clear();
  }
}
