/**
 * Moloch's raids on the player's Inferno yard, sized as the surface's wild
 * raids are (owner, 30 Dec 2026: "try and model inferno closely to
 * overworld", `docs/design/wild-raids.md` §13). There is no ladder of its
 * own: the army comes from what stands in the yard (`raidArmy.ts`), and the
 * threat's row in `RaidThreatConfig.ts` gives its size, sides, drops and
 * champion. Only what the Inferno has differently is here.
 */

/**
 * The one number the Inferno's raids are tuned by: every army's size times
 * this, on top of the yard's own size, the threat's and the player's more /
 * same / less choice. 1 is the surface's own sizing. 0.8, since the Inferno
 * yards have no champion at home and fewer towers: simulated on copies of
 * real yards with the monsters they really keep, 40 / 59 / 61 / 83% of the
 * yard is left at Under Hall 3 to 6 (at 1: 31 / 52 / 55 / 82), next to
 * 56 / 64 / 71 / 77% on the surface; an army is 1.4 to 1.9 times the room for
 * defenders, as there (30 Dec 2026).
 */
export const INFERNO_RAID_SIZE = 0.8;

/**
 * Each surface raider's Inferno counterpart: the monster that goes for the
 * same buildings and does the same job in a raid (`raidArmy.ts`'s roles). A
 * swap keeps the housing space, not the count, so an army is as big against
 * the Compounds as the surface's is against the Housing.
 *
 * - Tanks: Octo-Ooze and Ichi to Zagnoid, Crabatron to Grokus, D.A.V.E. to
 *   King Wormzer.
 * - Damage: Pokey, Fink and Bandito to Spurtz; Fang and Project X to Sabnox.
 * - Loot: Bolt and Brain to Malphus; the flying Teratorn to Balthazar.
 * - Eye-ra, who blows up walls, to Valgos, who breaks them.
 * - The healers, Vorg and Zafreeti: the Inferno has none, so its one flyer,
 *   Balthazar, comes in their place.
 */
export const INFERNO_RAID_SWAP: Readonly<Record<string, string>> = {
  C1: "IC1",
  C2: "IC2",
  C3: "IC3",
  C4: "IC1",
  C5: "IC4",
  C6: "IC2",
  C7: "IC1",
  C8: "IC7",
  C9: "IC3",
  C10: "IC6",
  C11: "IC7",
  C12: "IC8",
  C14: "IC5",
  C15: "IC5",
  C16: "IC5",
};

/**
 * The least seconds after the last drop the raiders still standing go home.
 * The surface has no limit at threat 0; an Inferno yard with few towers would
 * then hold the player about 11 minutes, so the limit of every other step
 * counts there too, as it has since beta 11.
 */
export const INFERNO_RAID_LEAVE_SECONDS = 180;
