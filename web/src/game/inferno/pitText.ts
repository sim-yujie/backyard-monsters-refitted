import type { PitFloorView, PitLanding, PitView } from "@/api/inferno";
import { YARD_MARGIN, toIso, yardSize } from "@/game/yard/YardGrid";

/**
 * Moloch's Pit (beta 12, the server's `services/inferno/pit.ts`): where it
 * stands on the Inferno yard, what a tap on it says, and the words of its
 * window, its floors and its raid. The server decides everything; this only
 * draws and words what it answered.
 */

/**
 * The pit's drawn size, as a share of its picture's own (owner, desk pitsize1,
 * 30 Dec 2026: 45%, a bit bigger than the Under Hall). Its reach, its tap area
 * and its distance from the plot follow it.
 */
export const PIT_SIZE = 0.45;

/** How far out from the plot's north edge the pit's middle stands, yard units. */
export const PIT_OFFSET = 240 * PIT_SIZE;

/**
 * The middle of the pit, yard units: outside the middle of the plot's north
 * edge (yard 0, -y), whatever the plot's size. North is the Yard Planner's
 * north, the top of its flat view (owner, desk pit-pick, 13 Dec 2026), which
 * the isometric yard shows as its upper-right edge.
 */
export const pitCentreFor = (_yardWidth: number, yardHeight: number): { x: number; y: number } => ({
  x: 0,
  y: -yardHeight / 2 - PIT_OFFSET,
});

/** Grass beyond the pit's picture, so the camera can bring it in from the world's edge. */
const PIT_HEADROOM = 260;

/**
 * The pit's picture reaches this far above its middle, world pixels (the
 * Cinder Rift files, `PitSprite.ts`: 535 x 420 world at full size, the middle
 * 232 down; its name sits just over it).
 */
export const PIT_ART_TOP = 236 * PIT_SIZE;

/** The pit's picture reaches this far to either side of its middle, world pixels. */
const PIT_ART_HALF_WIDTH = 276 * PIT_SIZE;

/**
 * The Inferno yard's margin while the pit shows: enough for the pit, which
 * stands outside the plot to the north, and never less than {@link YARD_MARGIN}.
 */
export const pitYardMargin = (expansionLevel: number): number => {
  const [width, height] = yardSize(expansionLevel);
  const extentX = (width + height) / 2;
  const extentY = (width + height) / 4;
  const centre = pitCentreFor(width, height);
  const origin = toIso(centre.x, centre.y);
  const needX = origin.x + PIT_ART_HALF_WIDTH - extentX;
  const needY = -(origin.y - PIT_ART_TOP) - extentY;
  return Math.max(YARD_MARGIN, Math.ceil(Math.max(needX, needY) + PIT_HEADROOM));
};

export const PIT_TITLE = "Moloch's Pit";

/** What a tap on the pit says while it is sealed. */
export const pitSealedNote = (pit: Pick<PitView, "raidWaiting" | "raidHall" | "raid">): string => {
  if (!pit.raidWaiting) {
    return `Something stirs under the rock. Upgrade your Under Hall to level ${pit.raidHall} and Moloch will come to defend his pit.`;
  }
  if (pit.raid.tries === 0) {
    return "Moloch guards this pit. When he raids your yard, keep 90% of it standing to break the seal.";
  }
  return `Moloch still holds the seal. Your best defence kept ${Math.floor(pit.raid.best * 100)}% of your yard standing: you need 90%. He comes back once your yard is repaired.`;
};

/** The floor row's state in the pit's window. */
export type PitFloorState = "cleared" | "next" | "locked";

export const pitFloorState = (floor: PitFloorView, next: number | null): PitFloorState =>
  floor.cleared ? "cleared" : floor.floor === next ? "next" : "locked";

/** "400K", "1.5M": a floor's loot, short. */
export const shortAmount = (value: number): string => {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
};

/**
 * What a milestone gives, by the id the server sends: Gobbard (IC9, the
 * owner's pick for new Inferno monster 1, 12 Dec 2026) and the Pit Lantern
 * (no art yet).
 */
const MILESTONE_NAMES: Readonly<Record<string, string>> = {
  IC9: "Gobbard, a new Inferno monster",
  pitLantern: "the Pit Lantern decoration",
};

/** Short names for the pit map's cards and Gobbard's cage. */
const MILESTONE_SHORT: Readonly<Record<string, string>> = {
  IC9: "Gobbard",
  pitLantern: "Pit Lantern",
};

/** What a milestone pays besides Shiny, short ("Gobbard", "Pit Lantern"), or null. */
export const milestoneName = (milestone: NonNullable<PitFloorView["milestone"]>): string | null => {
  const id = milestone.monster ?? milestone.decoration;
  if (!id) return null;
  return MILESTONE_SHORT[id] ?? (milestone.monster ? "New monster" : "Decoration");
};

/** A milestone's words: "25 Shiny + the Pit Lantern". */
export const milestoneText = (milestone: NonNullable<PitFloorView["milestone"]>): string => {
  const parts = [`${milestone.shiny} Shiny`];
  if (milestone.monster) parts.push(MILESTONE_NAMES[milestone.monster] ?? "a new Inferno monster");
  if (milestone.decoration) parts.push(MILESTONE_NAMES[milestone.decoration] ?? "a decoration");
  return parts.join(" + ");
};

/** The floor card's line under its name (its state shows beside the name). */
export const floorLine = (floor: PitFloorView, state: PitFloorState): string => {
  if (state === "cleared") return "Loot and reward paid out";
  if (state === "locked") return `Clear floor ${floor.floor - 1} first`;
  return "Deal 90% damage to clear it";
};

/** The next floor's damage bar label: the best attack so far. */
export const bestDamageText = (best: number): string => `Best damage: ${best}%`;

export const PIT_INTRO =
  "Attack with your Compound's monsters. Deal 90% damage to clear a floor. The damage you deal to a floor stays for your next attack on it.";

export const PIT_DONE = "You have cleared every open floor. Moloch is digging deeper: more floors are coming.";

/** The end panel's way back to the pit's window. */
export const PIT_RETURN = "Back to the pit";

/** A floor's name, as the attack screen and the result call it. */
export const pitFloorName = (floor: number): string => `${PIT_TITLE}, floor ${floor}`;

/** The pit's refusals, in words; `refresh` asks the window to read the pit again. */
export const pitRefusal = (reason: string | null): { text: string; refresh: boolean } => {
  switch (reason) {
    case "noMonsters":
      return { text: "You need monsters in your Compound to attack the pit.", refresh: false };
    case "pitSealed":
      return { text: "Moloch's Pit is still sealed. Hold off his pit raid to open it.", refresh: true };
    case "notNextFloor":
    case "floorClosed":
    case "pitDone":
      return { text: "That floor is not open to you now. The list shows where you are.", refresh: true };
    case "underAttack":
      return { text: "Your Inferno yard is under attack. Try again when the attack is over.", refresh: false };
    case "lastAttackLanding":
      return { text: "Your last attack there is still being worked out. Try again in a minute.", refresh: false };
    default:
      return { text: "The pit attack could not start. Try again in a moment.", refresh: true };
  }
};

/** The end panel's result for a floor, from the damage (the landing's when it has come). */
export const pitOutcome = (
  floor: number,
  damage: number,
  landing?: PitLanding | null,
): { title: string; outcome: string; tone: "win" | "lose" } => {
  const cleared = landing ? landing.cleared : damage >= 90;
  if (!cleared) {
    return {
      title: `Floor ${floor}: ${Math.floor(damage)}%`,
      outcome: "90% damage clears a floor. The damage you did stays, so your next attack goes on from here.",
      tone: "lose",
    };
  }
  const reward = landing?.milestone ? ` You earned ${milestoneText(landing.milestone)}!` : "";
  const next = landing && landing.next === null ? " That was the last open floor." : ` Floor ${floor + 1} is open.`;
  return { title: `Floor ${floor} cleared!`, outcome: `You broke through floor ${floor} of Moloch's Pit.${reward}${next}`, tone: "win" };
};

/* ── The pit raid (the raid alert's and result's words) ── */

export const PIT_RAID_TITLE = "MOLOCH GUARDS HIS PIT!";

/** The alert's line under Moloch's name; at most 38 characters. */
export const pitRaidLead = (coming: number): string => `${coming} monsters come for your yard!`;

/** The alert's rule line: what winning means. */
export const PIT_RAID_RULE = "Defend: keep 90% of your yard standing to open his pit.";

export const PIT_RAID_WON = { title: "The pit is open!", line: "You held off Moloch: his pit north of your yard is open. Tap the pit to fight down its floors." } as const;

/** Said once, with the camera on the pit, the first time the yard opens with the pit open. */
export const PIT_OPEN_NOTICE = "Moloch's Pit is open! Tap it to fight down its floors.";

export const PIT_RAID_LOST = {
  title: "The pit stays sealed",
  line: "You need 90% of your yard standing. Nothing was stolen: repair your yard, build up your defences, and Moloch will come again.",
} as const;
