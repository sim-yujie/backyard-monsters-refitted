/**
 * Enum representing in-game rewards.
 * @enum {string}
 */
export enum Reward {
  VORG = "unblockVorg",
  SLIMEATTIKUS = "unblockSlimeattikus",
  REZGHUL = "unlockRezghul",
  KORATH = "KorathReward",
  /**
   * The Korath power Monster Madness used to pay (beta 9). Kept in the saves
   * that hold it, but read by nothing: his abilities unlock with crystals only
   * (owner, 1 Dec 2026; `services/events/championCrystals.ts`). Not
   * {@link KORATH}: old saves carry a `KorathReward` of 3 that the Town Hall 7
   * gift used to write, which never meant anything in this game.
   */
  KORATH_POWER = "korathPower",
  /**
   * Monster Madness crystals not yet spent, and Gorgo's, Drull's and Fomor's
   * unlocked ability counts (`services/events/championCrystals.ts`).
   */
  MM_CRYSTALS = "mmCrystals",
  CHAMPION_ABILITIES = "championAbilities",
  /**
   * The end (unix s) of the last Monster Madness run whose unclaimed clear
   * was paid on a load (`services/events/monsterMadnessClaims.ts`): runs up
   * to it are settled.
   */
  MM_SETTLED = "mmSettled",
  KRALLEN = "krallenReward",
  SPURTZ1 = "spurtzCannonReward",
  SPURTZ2 = "spurtzCannonReward2",
  DIAMOND_SPURTZ = "spurtzCannonReward3",
  /**
   * Brukkarg War's Spurtz Cannon prizes (beta 10, `config/SpurtzConfig.ts`).
   * Not Flash's ids above: old saves and the sandbox yards carry those from
   * the Town Hall 9 unlock removed in beta 5.9, and must not open the build.
   */
  BRUKWAR_SPURTZ1 = "brukwarSpurtz1",
  BRUKWAR_SPURTZ2 = "brukwarSpurtz2",
  BRUKWAR_DIAMOND_SPURTZ = "brukwarSpurtz3",
  /**
   * The Spurtz Cannons the player has won, as their tiers, `{ value: [2, 1] }`
   * (beta 10, owner 30 Nov 2026): at most two, each a new cannon or a tier up
   * a battle event clear paid (`config/SpurtzConfig.ts`,
   * `services/events/clearPrize.ts`). It replaces the three Brukkarg War
   * prizes above, which still read as cannons won.
   */
  SPURTZ_CANNONS = "spurtzCannons",
  GOLDEN_DAVE = "goldenDAVE",
  DAVE_STATUE = "daveStatue",
  IMPROVED_HCC="improvedHCC",
  EXTRA_TILES = "extraTiles",
  YARD_PLANNER_EXTRA_SLOTS = "yardPlannerExtraSlots",
}

/**
 * Enum representing Korath reward abilities.
 * @enum {number}
 */
export enum KorathReward {
  BURN = 1,
  BREATH_OF_FIRE = 2,
  FISTS_OF_DOOM = 3,
}
