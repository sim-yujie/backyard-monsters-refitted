import {
  hasFireball,
  hasFlame,
  hasFrostbite,
  hasQuake,
  powerForAbilities,
  type ChampionAbilityId,
} from "@/game/combat/rules";

/**
 * Monster Madness crystals on the page (owner's grilling, 27 Nov 2026): a
 * clear of a run pays a crystal; one spent on Gorgo, Drull, Fomor, Korath or
 * the player's own Krampus (type 7, owner 20 Dec 2026) unlocks his next ability. The server keeps them in the yard's `rewards`
 * (`server/src/services/events/championCrystals.ts`), which `/base/load`
 * carries and the crystal and ladder routes hand back; this reads them the
 * same way and holds the words the windows show.
 */

/** Gorgo, Drull, Fomor, Korath and the player's own Krampus: the champions a crystal can be spent on. */
export const CRYSTAL_CHAMPION_TYPES: readonly number[] = [1, 2, 3, 4, 7];

/** Abilities each champion can unlock. */
export const ABILITIES_PER_CHAMPION = 3;

/** Korath's type, whose abilities are his Flash powers. */
const KORATH_TYPE = 4;

/** The player's own Krampus's type (G7, the Ice Throne's prize). */
export const OWNED_KRAMPUS_TYPE = 7;

/**
 * The champion of type `t` the player owns, for crystals (owner, 29 Nov 2026:
 * a crystal goes only on a champion the player owns): one in the cage
 * (status 0) or frozen in the Chamber (status 1). A juiced one (2) is not
 * owned. The server's `ownsChampion` (`services/events/championCrystals.ts`)
 * is the same rule.
 */
export const ownedEntry = <T extends { readonly t?: unknown; readonly status?: unknown }>(
  champions: readonly T[] | null | undefined,
  t: number,
): T | null =>
  (champions ?? []).find((one) => {
    const status = Number(one.status ?? 0);
    return Number(one.t) === t && (status === 0 || status === 1);
  }) ?? null;

/**
 * Whether a crystal has somewhere to go now (owner, 29 Nov 2026): a
 * champion the player owns ({@link ownedEntry}) with an ability still
 * locked, at the level that ability needs ({@link ABILITY_LEVELS}). When
 * none can take one, the windows say the crystals are saved rather than
 * offer Spend.
 */
export const canTakeCrystal = (save: { readonly rewards?: unknown; readonly champion?: unknown }): boolean => {
  const champions = Array.isArray(save.champion) ? (save.champion as { t?: unknown; status?: unknown; l?: unknown }[]) : [];
  return CRYSTAL_CHAMPION_TYPES.some((t) => {
    const owned = ownedEntry(champions, t);
    const count = abilitiesUnlocked(save.rewards, t);
    const need = ABILITY_LEVELS[count];
    return owned !== null && need !== undefined && Math.floor(Number(owned.l) || 1) >= need;
  });
};

/**
 * The crystal's pictures (owner's pick B "smoky glass", 30 Nov 2026): a
 * cushion-cut gem of dark smoked glass full of rainbow mist that it breathes
 * out. Every frame was painted by Codex's sol model and only cut and lined up
 * in code (`shots/crystal-art/r3`, branch feat/crystal-art). Each file has a
 * 128 px copy and a 256 px `@2x` copy ({@link crystalAt2x}).
 *
 * - {@link CRYSTAL_ICON}: the still crystal (gem and mist together), the one
 *   plain picture for every place that shows it as an `<img>`.
 * - {@link CRYSTAL_GEM_FRAMES} / {@link CRYSTAL_MIST_FRAMES}: three painted
 *   moments of the mist inside the gem and of the mist leaving it, which
 *   `ui/events/crystalArt.ts` crossfades into a slow loop.
 * - {@link CRYSTAL_SHADES}: the crystal once given to a champion, its mist in
 *   his colour (owner: Fomor purple, Gorgo dark blue, Drull deep crimson,
 *   Korath dark orange, Krampus snow blue).
 */
const CRYSTAL_DIR = "/events/crystal"; // art path, not fetched (its users ask through artUrl())

/** The crystal's still picture: gem and mist together. */
export const CRYSTAL_ICON = `${CRYSTAL_DIR}/still.webp`;

/** The gem at three moments of the mist inside it, for the moving crystal. */
export const CRYSTAL_GEM_FRAMES: readonly string[] = [1, 2, 3].map((n) => `${CRYSTAL_DIR}/gem-${n}.webp`);

/** The mist leaving the gem at the same three moments (transparent round the gem). */
export const CRYSTAL_MIST_FRAMES: readonly string[] = [1, 2, 3].map((n) => `${CRYSTAL_DIR}/mist-${n}.webp`);

/** A crystal picture's sharp-screen copy: `still.webp` -> `still@2x.webp`. */
export const crystalAt2x = (path: string): string => path.replace(/\.webp$/, "@2x.webp");

/**
 * A champion's crystal colour: the picture of a crystal given to him, and his
 * colour as CSS `r g b` for the glow round the abilities it unlocked.
 */
export interface CrystalShade {
  readonly name: string;
  readonly picture: string;
  readonly rgb: string;
}

const shade = (name: string, rgb: string): CrystalShade => ({ name, picture: `${CRYSTAL_DIR}/shade-${name}.webp`, rgb });

/** Each champion's crystal colour by type: the player's own Krampus (7) wears the raid Krampus's (6). */
const KRAMPUS_SHADE = shade("krampus", "150 208 250");
export const CRYSTAL_SHADES: Readonly<Record<number, CrystalShade>> = {
  1: shade("gorgo", "40 86 226"),
  2: shade("drull", "198 24 54"),
  3: shade("fomor", "148 66 238"),
  4: shade("korath", "224 106 20"),
  6: KRAMPUS_SHADE,
  7: KRAMPUS_SHADE,
};

/** The crystal colour of champion type `t`, or null for one without. */
export const crystalShade = (t: number): CrystalShade | null => CRYSTAL_SHADES[t] ?? null;

const valueOf = (rewards: unknown, key: string): unknown => {
  const held = rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[key] : null;
  return held && typeof held === "object" ? (held as Record<string, unknown>).value : undefined;
};

const whole = (raw: unknown, top: number): number => {
  const value = Math.floor(Number(raw));
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), top) : 0;
};

/** Crystals the yard's `rewards` hold, not yet spent. */
export const crystalsHeld = (rewards: unknown): number => whole(valueOf(rewards, "mmCrystals"), 999);

/**
 * How many abilities champion type `t` has unlocked with crystals, 0 to 3
 * (the server's `abilitiesOf`). Crystals are the only way (owner, 1 Dec
 * 2026): beta 9's Monster Madness `korathPower` counts for nothing.
 */
export const abilitiesUnlocked = (rewards: unknown, t: number): number => {
  if (!CRYSTAL_CHAMPION_TYPES.includes(t)) return 0;
  const counts = valueOf(rewards, "championAbilities");
  return whole(counts && typeof counts === "object" ? (counts as Record<string, unknown>)[String(t)] : 0, 3);
};

/** One ability as the windows show it. */
export interface AbilityInfo {
  readonly id: ChampionAbilityId | "burn" | "breathOfFire" | "fistsOfDoom" | "frostbite" | "iceShards" | "blizzardStomp";
  readonly name: string;
  /** One short sentence. */
  readonly line: string;
  /**
   * The champion level a crystal needs to unlock it ({@link ABILITY_LEVELS}).
   * In a fight only Korath's Breath of Fire and Fists of Doom wait for a
   * level (4+, 5+, Flash's gates); the others, Krampus's too, work at any
   * level once unlocked.
   */
  readonly fromLevel: number;
}

/**
 * The champion level each ability needs before a crystal can unlock it,
 * ability 1, 2, 3, for Gorgo, Drull, Fomor, Korath and Krampus alike (owner, 29 Nov
 * 2026: "tier 1 abilities min L3, tier 2 at L4, tier 3 at L5"). The server's
 * `ABILITY_LEVELS` (`services/events/championCrystals.ts`) is the same table.
 */
export const ABILITY_LEVELS: readonly number[] = [3, 4, 5];

/** Each champion's three abilities, in unlock order. */
export const CHAMPION_ABILITIES: Readonly<Record<number, readonly AbilityInfo[]>> = {
  1: [
    { id: "stoneSkin", name: "Stone Skin", line: "Under half health he turns to stone and takes far less damage.", fromLevel: ABILITY_LEVELS[0]! },
    { id: "chestPound", name: "Chest Pound", line: "Towers near him shoot only him; attackers turn on him.", fromLevel: ABILITY_LEVELS[1]! },
    { id: "groundSlam", name: "Ground Slam", line: "Every 4th blow stuns towers and monsters near him for 1 s.", fromLevel: ABILITY_LEVELS[2]! },
  ],
  2: [
    { id: "bloodthirst", name: "Bloodthirst", line: "Heals a little from the damage he deals.", fromLevel: ABILITY_LEVELS[0]! },
    { id: "twinBite", name: "Twin Bite", line: "Every 3rd blow his second head bites too.", fromLevel: ABILITY_LEVELS[1]! },
    { id: "obsidianHide", name: "Obsidian Hide", line: "Up to -15% damage taken. Immune to Burn, chill and frostbite.", fromLevel: ABILITY_LEVELS[2]! },
  ],
  3: [
    { id: "healingMist", name: "Healing Mist", line: "Heals the hurt monsters around him; champions less.", fromLevel: ABILITY_LEVELS[0]! },
    { id: "bubble", name: "Bubble", line: "Shields the most hurt monster near him.", fromLevel: ABILITY_LEVELS[1]! },
    { id: "acidSpit", name: "Acid Spit", line: "Marks his target: every hit on it does more.", fromLevel: ABILITY_LEVELS[2]! },
  ],
  4: [
    { id: "burn", name: "Burn", line: "Sets foes on fire. Frost can't chill or frostbite Korath.", fromLevel: ABILITY_LEVELS[0]! },
    { id: "breathOfFire", name: "Breath of Fire", line: "Shoots fireballs at flyers.", fromLevel: ABILITY_LEVELS[1]! },
    { id: "fistsOfDoom", name: "Fists of Doom", line: "Every few swings a quake hits all around him.", fromLevel: ABILITY_LEVELS[2]! },
  ],
  // The player's own Krampus (owner, 20 Dec 2026): what the raid Krampus has by his level, by crystals.
  7: [
    { id: "frostbite", name: "Frostbite", line: "His blows leave frostbite and may freeze a tower solid.", fromLevel: ABILITY_LEVELS[0]! },
    { id: "iceShards", name: "Ice Shards", line: "Throws ice shards at flyers that chill them.", fromLevel: ABILITY_LEVELS[1]! },
    { id: "blizzardStomp", name: "Blizzard Stomp", line: "Every few blows a stomp hits and slows towers near him.", fromLevel: ABILITY_LEVELS[2]! },
  ],
};

/**
 * The names of the abilities champion type `t` fights with at `level` with
 * `unlocks` of its three unlocked, in unlock order. Gorgo's, Drull's and
 * Fomor's work at any level once unlocked; Korath's Breath of Fire and Fists
 * of Doom still wait for his level 4 and 5 (Flash's gates, `champions.ts`).
 * Krampus's work at any level once unlocked (`krampusAbilities`).
 * None for a champion without crystal abilities.
 */
export const abilitiesInFight = (t: number, level: number, unlocks: number): string[] => {
  const list = CHAMPION_ABILITIES[t];
  if (!list) return [];
  const count = Math.min(Math.max(Math.floor(unlocks) || 0, 0), ABILITIES_PER_CHAMPION);
  if (t === OWNED_KRAMPUS_TYPE) {
    const id = championIdOf(t);
    const power = powerForAbilities(id, count);
    const on = [hasFrostbite(id, level, power), hasFireball(id, level, power), hasQuake(id, level, power)];
    return list.filter((_, index) => on[index]).map((ability) => ability.name);
  }
  if (t !== KORATH_TYPE) return list.slice(0, count).map((ability) => ability.name);
  const power = powerForAbilities("G4", count);
  const on = [hasFlame("G4", power), hasFireball("G4", level, power), hasQuake("G4", level, power)];
  return list.filter((_, index) => on[index]).map((ability) => ability.name);
};

/** The champion's id in the fight rules, `G1`..`G4`, `G7`. */
export const championIdOf = (t: number): string => `G${t}`;

/** The champion's name. */
export const CRYSTAL_CHAMPION_NAMES: Readonly<Record<number, string>> = {
  1: "Gorgo",
  2: "Drull",
  3: "Fomor",
  4: "Korath",
  7: "Krampus",
};

/** The rewards after a crystal or ladder answer, merged over the ones held. */
export const mergedRewards = (held: unknown, answer: unknown): Record<string, unknown> | null => {
  if (!answer || typeof answer !== "object") return null;
  const base = held && typeof held === "object" ? (held as Record<string, unknown>) : {};
  return { ...base, ...(answer as Record<string, unknown>) };
};
