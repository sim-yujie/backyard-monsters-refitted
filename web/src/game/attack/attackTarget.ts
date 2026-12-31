import type { BaseLoadResponse, ChampionSaveEntry, PlayerCell, Resources } from "@/api/types";
import type { MonsterLevels, MonsterRanks, Roster } from "@/game/combat/rules/types";
import type { OffsetCell } from "@/game/HexGrid";
import type { EventYardTarget } from "@/game/eventYards/eventYardAttack";
import type { WastelandTarget } from "@/game/wasteland/wastelandAttack";
import { repeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";

/**
 * The one-shot handoff between the screen that chose a target and the screen
 * that opens it (`docs/design/attack-flow.md` §F1 "Where the target goes").
 *
 * `SceneManager.goTo` takes a name and nothing else, so the target rides in a
 * module variable between the click and the next scene's `enter()`, the same
 * way `api/auth.ts`'s session and `api/http.ts`'s token outlive one call. A
 * target is consumed, not read: the scene that opens it clears it, so a stale
 * choice can never leak into an unrelated visit.
 *
 * Two doors, two targets. Attack from the map sets an {@link AttackTarget} and
 * goes to the attack scene. View yard on a foreign cell sets a
 * {@link ViewTarget} and goes to the yard scene, which shows the yard read-only
 * and — if the cell can be attacked — offers an Attack button that issues the
 * attack load itself and hands the response on inside `AttackTarget.load`, so
 * the attack scene skips the fetch it was just handed.
 */

/**
 * What kind of cell is being opened. Decides the `/base/load` mode: a wild
 * monster camp takes `wmview`/`wmattack`, a player's main yard or outpost takes
 * `view`/`attack` (`server/src/enums/Base.ts`).
 */
export type AttackTargetKind = "wild" | "main" | "outpost";

/**
 * What a look can open: any attack target's kind, or `friend`, a friend's
 * main yard opened to help in (`docs/design/friends.md` §3.3, issue #372).
 * A friend's yard is loaded with `type: "help"` and never attacked from the
 * visit, so it is not an {@link AttackTargetKind}.
 */
export type ViewTargetKind = AttackTargetKind | "friend";

/** A wild cell's name as the map's cell panel shows it: "Kozu camp". */
export const campTitle = (tribe: string): string => `${tribe} camp`;

/** A target's name as the map shows it: the tribe's camp, or the player's yard name. */
export const targetTitle = (name: string, kind: AttackTargetKind): string =>
  kind === "wild" ? campTitle(name) : name;

/**
 * One own cell's housing, as the map cell carries it in `m`
 * (`docs/specs/maproom2.md:286-290`: `hcc`, `h`, `hstage`, `hid`, `housed`,
 * `space`, `hcount`, `finishtime`, …).
 *
 * Kept whole rather than reduced to `housed` because the attack save's
 * `monsterupdate` is `[{ baseid, m }]` per cell and the server writes each
 * `m` verbatim over the cell's housing (`monsterUpdateHandler.ts`,
 * `docs/server-api.md` "Save write keys"): a blob missing `hid` or `space`
 * would erase them. The save builder subtracts what was flung from
 * `m.housed` and sends the rest untouched.
 */
export interface RosterSource {
  readonly baseid: string;
  readonly m: NonNullable<PlayerCell["m"]>;
  /**
   * On an outpost whose damage protection ran when the map was read: when
   * it ends (server seconds, the cell's `pe`; 0 when the map did not say)
   * and where it sits. Flinging from it ends that shield (desk card
   * pvp-war1, `shieldedSources.ts`).
   */
  readonly shield?: { readonly ends: number; readonly col: number; readonly row: number };
}

/**
 * The attacker's siege weapon inventory, `save.siege` on the own-yard load
 * (`docs/specs/combat.md:440-464`). Opaque to the server, which stores and
 * echoes it (`docs/server-api.md:783`); the Flash shape is a map of weapon id
 * to `{ quantity, … }`. The attack save sends it back, decremented, as
 * `attackersiege`, which overwrites `userSave.siege` (`baseSave.ts`).
 */
export type SiegeInventory = Readonly<Record<string, unknown>>;

/**
 * What the attacker has to send, gathered on the map before the yard opens —
 * the same moment the Flash client fills `ATTACK._curCreaturesAvailable`
 * (`docs/specs/combat.md:278-286`, `PopupAttackA.as:214-239`).
 */
export interface AttackRoster {
  /**
   * Monster counts summed across the attacker's own cells whose flinger reaches
   * the target. Only ids with a positive count.
   */
  readonly monsters: Roster;
  /** Academy levels by roster id; an absent id is level 1. */
  readonly levels: MonsterLevels;
  /**
   * Monster Lab ranks by roster id (issue #352): what the attacker's monsters
   * fight with. Absent, or an absent id, is rank 0.
   */
  readonly ranks?: MonsterRanks;
  /**
   * Every champion the attacker owns, as the own-yard save lists them. The
   * attack load declares all of them, as `ATTACK.AttackData()` does; which one
   * may be flung (`hp > 0`, `status === 0`) is the army panel's question.
   */
  readonly champions: readonly ChampionSaveEntry[];
  /**
   * The highest flinger level among the cells in range, which sets the fling
   * capacity (`combat.md:293-304`). 0 when no cell reaches the target.
   */
  readonly flingerLevel: number;
  /**
   * What one fling may carry, when the server set it for this attack: a
   * Moloch tribe's is a Housing Bunker's load (Inferno R11, `flingercapacity`
   * of `POST /bm/inferno/attack/start`), a Descent's the Descent flinger's.
   * Absent: the Map Room 2 flinger's payload (`flingerPayload`).
   */
  readonly flingCapacity?: number;
  /**
   * The attacker's catapult level, 0 when none: the Catapult building's level
   * from the own-yard load, or the save's `catapult` field when that is higher
   * (`attackEntry.ts`, `ownCatapultLevel`).
   */
  readonly catapultLevel: number;
  /**
   * The own cells whose housing `monsters` was summed from — every own cell
   * in flinger range that carries an `m` blob, main yard and outposts alike,
   * ordered by base id. What `monsterupdate` is built from.
   */
  readonly sources: readonly RosterSource[];
  /**
   * The shielded outposts in reach are left out of `sources` (and of
   * `monsters`) so they keep their shield: the attack load says so to the
   * server (`shields: "keep"`), which leaves them out too (desk card pvp-war1).
   */
  readonly keepShields?: boolean;
  /** The attacker's siege inventory, or null when the save carries none. */
  readonly siege: SiegeInventory | null;
  /**
   * The attacker's own resource pool and caps (`r1`..`r4`, `r1max`..`r4max`)
   * from the own-yard load, which prices Catapult bombs
   * (`GLOBAL.as:819`, `_attackersResources = GLOBAL._resources`). The attack
   * load's `resources` is the defender's, so it cannot stand in. Null when
   * the own save carries none.
   */
  readonly resources: Resources | null;
  /**
   * The attacker's storage cap from the same load (`attackerStorage.ts`,
   * `storageCapOf`), which bounds the loot they keep (issue #166). Null or
   * absent when unknown.
   */
  readonly storageCap?: number | null;
  /**
   * The attacker's shiny from the same load, for the HUD during the attack.
   * Absent reads as unknown.
   */
  readonly credits?: number;
}

/** The cell an attack is about to open. */
export interface AttackTarget {
  /** The defender's base id, as the map cell carries it. */
  readonly baseid: string;
  readonly kind: AttackTargetKind;
  /** Where on the Map Room 2 world it is; a Map Room 1 target has no cell. */
  readonly cell?: OffsetCell;
  /** A Map Room 2 camp's level: Attack over names the camp to attack instead (patch 8.3). */
  readonly campLevel?: number;
  /** Owner username, or the tribe name of a wild monster camp. */
  readonly name: string;
  /** The defender's user id when a player owns it (not a wild camp); the friend warning reads it. */
  readonly owner?: number;
  /**
   * The player's own alliance, when the defender is in it too (beta 7): the
   * "X is in your alliance, attack anyway?" confirm reads it. Absent otherwise.
   */
  readonly ally?: { readonly name: string; readonly image: number };
  readonly roster: AttackRoster;
  /**
   * The Map Room the attack load names, when it is not the client's default
   * (2). A Map Room 1 attack sends 1: it is what makes `wmattack` find a Map
   * Room 1 tribe and bind its session (issue #161, `mr1TribeAttack.ts`).
   */
  readonly mapversion?: number;
  /**
   * The attack load's response, when the caller already issued it. Set by the
   * yard scene's Attack button (View yard → Attack), left out from the map, in
   * which case the attack scene fetches it.
   */
  readonly load?: BaseLoadResponse;
  /**
   * The Descent yard attacked, 1 to 13: the `descentyard` of the server's
   * Descent attack start (`POST /bm/inferno/attack/start`). From yard 7 the
   * fight burns surface monsters, as the server's replay of it does (Inferno
   * WP 1.21). Absent outside the Descent.
   */
  readonly descentYard?: number;
  /**
   * A Moloch tribe from the Inferno map (Inferno WP 2.9): its yard, `"214"`
   * to `"234"`, is fought as an Inferno yard, as the server's tribe start
   * serves it and its landing replays it. Absent for anything else.
   */
  readonly infernoTribe?: boolean;
  /**
   * A floor of the Cinder Pit (beta 12), 1-based: fought as a Moloch tribe
   * (`infernoTribe`), cleared at 90% damage. Absent for anything else.
   */
  readonly pitFloor?: number;
  /**
   * DEV ONLY, the Pit test page's own fight (`src/pitTest/`): a made-up army
   * nothing is saved of, which may also run at 4x (`AttackSession.fightSpeeds`).
   */
  readonly pitTest?: true;
  /**
   * Another player's Inferno yard from the Inferno map (Inferno WP 3.5),
   * fought as an Inferno yard with the Inferno yard's Housing Bunker army, as
   * a tribe is. Once started it counts (owner, 27 Oct), so it is saved even
   * when nothing was flung. Absent for anything else.
   */
  readonly infernoPlayer?: boolean;
  /**
   * Moloch's raid on the player's own Inferno yard (beta 11): played in the
   * raid scene on the Inferno's tables, and left for the Inferno yard.
   */
  readonly infernoRaid?: boolean;
  /**
   * A Frostmaw yard of the Frozen Wasteland (`POST /bm/wasteland/attack/start`):
   * fought under the Frostmaw rules (`frostmaw.ts`: the warm bonus, the
   * Throne's Krampus from the Town Hall), as the server's landing replays it.
   * Absent for anything else.
   */
  readonly frostmaw?: boolean;
  /**
   * A Brukkarg event yard from its Events card (beta 10): fought as a Map
   * Room 1 tribe, its way out leads home, and its end panel says what the
   * attack did for the event (`game/eventYards/eventYardAttack.ts`).
   */
  readonly eventYard?: EventYardTarget;
  /**
   * A Frozen Wasteland yard from its map (Frostmaw, `game/wasteland/wastelandAttack.ts`):
   * fought as a Map Room 1 tribe under the Frostmaw rules ({@link frostmaw}),
   * its way out leads home, where the map opens again. Absent elsewhere.
   */
  readonly wasteland?: WastelandTarget;
}

/**
 * Whether the attack is fought from the Inferno yard: a Moloch tribe or
 * another player's Inferno yard from the Inferno map. Its HUD shows the
 * Inferno purse and its ways out lead back to the Inferno yard.
 */
export const fromInfernoYard = (
  target: Pick<AttackTarget, "infernoTribe" | "infernoPlayer" | "infernoRaid"> | null | undefined,
): boolean => target?.infernoTribe === true || target?.infernoPlayer === true || target?.infernoRaid === true;

/** A foreign cell the yard scene is about to show read-only. */
/** What a Wasteland yard's View carries (`ViewTarget.wastelandLook`). */
export interface WastelandLookTarget {
  /** Whose map: null for the player's own, else the friend's who called for help on this yard. */
  readonly owner: number | null;
  /** The friend's name on a friend's yard, for the bar's "Viewing only · <name>'s yard"; null on the own map. */
  readonly ownerName: string | null;
  /** The bar's title: the yard's name and its damage ("Drift 3 · 45% destroyed"). */
  readonly title: string;
  /** Its status line: why it cannot be attacked yet, or what it holds; null for none. */
  readonly line: string | null;
  /** Attack (own map) or Help attack (a friend's called yard) on an open yard; null: Back to map only. */
  readonly go: "Attack" | "Help attack" | null;
}

export interface ViewTarget {
  /** The yard's base id; empty for a friend, whose main yard is looked up by `friend` on load. */
  readonly baseid: string;
  readonly kind: ViewTargetKind;
  /** A `friend` visit's friend: their user id, which the help calls name (#372). */
  readonly friend?: number;
  /** Where on the Map Room 2 world it is; Map Room 1 has no cells. */
  readonly cell?: OffsetCell;
  readonly name: string;
  /**
   * The Map Room the view load names, when it is not the client's default
   * (2): Map Room 1 sends 1, which is what makes `wmview` find a Map Room 1
   * tribe (`baseModeView.ts:20-21`).
   */
  readonly mapversion?: number;
  /**
   * Another player's Inferno yard from the Inferno map (WP 3.4): loaded with
   * `POST /bm/inferno/view`, to look at only (Flash's `iview`), and its Home
   * and Map lead back to the own Inferno yard and its map. Absent elsewhere.
   */
  readonly inferno?: boolean;
  /**
   * A Frozen Wasteland yard's View (owner, 12 Dec 2026): loaded with
   * `GET /bm/wasteland/view`, drawn with the frost looks, its own bar
   * (`WastelandViewBar`: its name and damage, Attack or Help attack on an
   * open yard, Back to map) in place of the dock. Absent elsewhere.
   */
  readonly wastelandLook?: WastelandLookTarget;
  /**
   * The attack this look could turn into, or null when the map's preconditions
   * refuse it — in which case the yard shows no Attack button at all (§4.1).
   */
  readonly attack: AttackTarget | null;
  /** Why `attack` is null, said as text when the yard opens (#153); null when it is not. */
  readonly refusal: string | null;
  /**
   * The visitor's own pool and shiny, from the map's own-yard load, for the
   * HUD (#60). The view load carries the defender's resources, so they
   * cannot stand in. Absent or null when the map never read the own yard;
   * the HUD then keeps its placeholders.
   */
  readonly own?:
    | { readonly resources: Resources | null; readonly credits?: number | undefined }
    | undefined;
}

let attackTarget: AttackTarget | null = null;
let viewTarget: ViewTarget | null = null;

/**
 * Records the cell the attack scene should open next. A hand attack may
 * record a new Repeat plan, so the session's remembered plans go (patch 10.1).
 */
export const setAttackTarget = (target: AttackTarget): void => {
  attackTarget = target;
  repeatPlanMemory.forgetAll();
};

/** Takes the pending attack target, clearing it. Null when nothing was set. */
export const consumeAttackTarget = (): AttackTarget | null => {
  const target = attackTarget;
  attackTarget = null;
  return target;
};

/** Records the foreign cell the yard scene should show next. */
export const setViewTarget = (target: ViewTarget): void => {
  viewTarget = target;
};

/** The pending view target, left in place: the yard scene has not taken it yet. */
export const peekViewTarget = (): ViewTarget | null => viewTarget;

/**
 * Takes the pending view target, clearing it. Null means the yard scene opens
 * the player's own yard, as it always did.
 */
export const consumeViewTarget = (): ViewTarget | null => {
  const target = viewTarget;
  viewTarget = null;
  return target;
};
