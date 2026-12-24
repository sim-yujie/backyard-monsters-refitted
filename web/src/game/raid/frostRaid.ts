import { GIFT_RAID_TITLE, GIFT_TRIBE } from "@/game/gift/christmasGift";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import type { RaidResult, RaidView } from "@/api/raid";
import { artUrl } from "../../artUrl";
import { classicLook } from "@/game/classicLook";
import { PAINTED_MONSTERS } from "@/game/portraits";
import { MOLOCH, isInfernoRaid } from "./infernoRaid";
import { tribeTitle } from "./raidText";
import { buildingName } from "@/game/yard/buildingArt";

/**
 * Frostmaw's frost raids (beta 10, owner 29 Nov 2026,
 * `docs/design/wild-raids.md` §12): the words and pictures of a frost raid.
 *
 * The server says a raid is one (`RaidView.frost`, tribe "Frost") and whether
 * the player has met Frostmaw yet (`RaidView.mystery`). Until they have, the
 * alert is a mystery: "???" for the tribe and for every monster's name and
 * count, each monster a black silhouette. After their first frost raid it
 * names Frostmaw, Krampus and the frost monsters. Nothing here is shown
 * outside a frost raid.
 */

/** A frost raid's tribe on the wire. */
export const FROST_TRIBE = "Frost";

/** The Frost Shaman's name, revealed after the player's first frost raid. */
export const FROSTMAW = "Frostmaw";

/** What the mystery shows in place of a name or a count. */
export const MYSTERY = "???";

/** What a frost raid's alert reads of a raid. */
export interface FrostAware {
  readonly tribe: string;
  readonly frost?: true;
  readonly mystery?: true;
  /** Moloch's raid on the Inferno yard (beta 11, `infernoRaid.ts`): named "Moloch", no "Tribe". */
  readonly inferno?: true;
}

/** Whether a raid (or a landed result) is one of Frostmaw's. */
export const isFrostRaid = (raid: { readonly tribe: string; readonly frost?: true }): boolean =>
  raid.frost === true || raid.tribe === FROST_TRIBE;

/** Whether a raid's alert is the mystery. */
export const isMystery = (raid: FrostAware): boolean => isFrostRaid(raid) && raid.mystery === true;

/**
 * The tribe's line on the alert, the lock and the fight's strip: "??? Tribe"
 * (neon: an unnamed tribe, not a missing word), "Frostmaw Tribe", or the
 * tribe's own ("Kozu Tribe"). The Christmas present's fight has no tribe: "Giant Pokey"; nor has the
 * Trojan Horse's: "Wild Monster" (its strip read "wild Tribe raid").
 */
export const raidTribeTitle = (raid: FrostAware): string =>
  isInfernoRaid(raid)
    ? MOLOCH
    : isMystery(raid)
      ? `${MYSTERY} Tribe`
      : isFrostRaid(raid)
        ? `${FROSTMAW} Tribe`
        : raid.tribe === GIFT_TRIBE
          ? GIFT_RAID_TITLE
          : raid.tribe === TROJAN_TRIBE
            ? "Wild Monster"
          : tribeTitle(raid.tribe);

/**
 * The alert's line under the tribe for the mystery (neon: never a count the
 * cards then hide), no longer than the plain alert's, so it wraps no deeper
 * on a short phone (layout check, 390x664).
 */
export const MYSTERY_LEAD = "An unknown frost force is coming!";

/** The threat pill's hint on a frost raid: it neither raises nor lowers the threat (owner). */
export const FROST_THREAT_HINT = "This raid won't change your Threat.";

/** The good defence's headline after a frost raid. */
export const FROST_GOOD_DEFENCE = `You held off ${FROSTMAW}'s frost raid!`;

/**
 * The good defence's headline after the Christmas chain's step 3 or 4: the
 * alert's "??? Tribe", as Frostmaw is not revealed until step 5 (owner, 10 Dec 2026).
 */
export const FROST_MYSTERY_GOOD_DEFENCE = `You held off the ${MYSTERY} Tribe's frost raid!`;

/** The Christmas chain's last step, Krampus's: its result reveals Frostmaw (server `FROST_KRAMPUS_STEP`). */
export const FROST_REVEAL_STEP = 5;

/**
 * Whether a landed frost raid's after-fight screens (the result and the
 * frequency popup) still hide Frostmaw: the Christmas chain's steps 3 and 4
 * (owner, 10 Dec 2026), as their alerts did. Step 5's result reveals him
 * (`reveal`), and every frost raid after the chain names him.
 */
export const hidesFrostmaw = (result: Pick<RaidResult, "tribe" | "chainStep" | "reveal">): boolean =>
  isFrostRaid(result) && result.reveal !== true && result.chainStep !== undefined && result.chainStep < FROST_REVEAL_STEP;

/** Where the winter trophy beating the Christmas chain's step 5 paid is (the result's banner, neon r1). */
export const FROST_PRIZE_WHERE = "Winter trophy · Build → Decorations";

/** The trophy's name for the banner: its building name, or a plain one. */
export const frostPrizeName = (type: number): string => buildingName(type) ?? "Frostmaw trophy";

/** The reveal's lore line: the owner's pick of three drafts (desk, 30 Nov 2026). */
export const FROSTMAW_LORE = "Old as the first snowfall, he sends his frozen tribe to any yard that burns too warm.";

/** The reveal's title, the line over the name (it answers the alert's "??? Tribe", neon r1) and its button. */
export const REVEAL_TITLE = "THE RAIDER REVEALED";
export const REVEAL_KICKER = `The ${MYSTERY} Tribe's Frost Shaman`;
export const REVEAL_BUTTON = "See battle results";

/** The Frost Shaman, big, for the reveal: the Modern look's flat painting, or the Classic one. */
export const frostmawPicture = (classic = classicLook()): string =>
  artUrl(`${import.meta.env.BASE_URL}tribes/frostmaw-${classic ? "classic" : "modern"}.webp`);

/**
 * Where the Frost Shaman's two eyes are on the alert's splash
 * (`popups/tribe_frost.v2.png`, 121 x 150), as shares of its width and
 * height: his silhouette keeps them lit, so it reads as a figure in the dark,
 * not a picture that failed (neon).
 */
export const SHAMAN_EYES: readonly { readonly x: number; readonly y: number }[] = [
  { x: 58.5 / 121, y: 41 / 150 },
  { x: 68.5 / 121, y: 40.5 / 150 },
];

/**
 * A monster's picture with a transparent ground, for its silhouette: the
 * 150 px Hatchery picture where the game has one (C1 to C15), else its
 * small icon. Painted cards keep their painted ground, so they cannot be cut.
 */
export const silhouetteArt = (id: string): string =>
  /^C([1-9]|1[0-5])$/.test(id) && PAINTED_MONSTERS.has(id)
    ? artUrl(`/assets/monsters/${id}-150.png`)
    : artUrl(`/assets/monsters/${id}-small.png`);

/** A champion's transparent picture at a level, for its silhouette (`G6_L6-150.png`). */
export const championSilhouetteArt = (t: number, level: number): string =>
  artUrl(`/assets/monsters/G${t}_L${Math.max(1, Math.min(6, level))}-150.png`);

/** A landed raid's reveal: the player's first frost raid, and only then. */
export const showsReveal = (result: Pick<RaidResult, "tribe" | "reveal">): boolean =>
  result.reveal === true && result.tribe === FROST_TRIBE;

/** The alert's raid, as the open alert or the mystery reads it. */
export type FrostRaidView = Pick<RaidView, "tribe" | "frost" | "mystery">;
