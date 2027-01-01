import { OWNED_KRAMPUS_TYPE } from "../../game-data/events/wastelandNumbers.js";
import { krampusRaisable } from "../../services/wasteland/krampusNotice.js";
import {
  YardChampionCrystalSchema,
  YardChampionFeedSchema,
  YardChampionForgetSchema,
  YardChampionRaiseSchema,
  YardChampionRenameSchema,
  YardChampionSchema,
  YardChampionStanceSchema,
  YardChampionTypedSchema,
} from "../../schemas/YardSchemas.js";
import { spendCrystal } from "../../services/events/championCrystals.js";
import { korathRaisable } from "../../services/inferno/korath.js";
import {
  championCancelEggGoneErr,
  KORATH_TYPE,
  planChampionEvolve,
  planChampionFeed,
  planChampionForget,
  planChampionHeal,
  planChampionJuice,
  planChampionRaise,
  planChampionRename,
  planChampionStance,
} from "../../services/yard/champion.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The Champion Cage's routes (`docs/design/yard-buildings.md` §7.2, issue
 * #123). The rules and prices are `services/yard/champion.ts`; starving and
 * passive healing happen in the catch-up (`services/yard/catchUpChampions.ts`)
 * before any of these runs. The wrapper charges the Shiny and writes once.
 */

/**
 * `POST /bm/yard/champion/raise` — put Gorgo, Drull or Fomor in the cage at
 * level 1, free, straight away. Korath too once the player owns an Inferno
 * yard and the new Inferno is on (owner I10, `services/inferno/korath.ts`), and
 * Krampus once their Ice Throne fell (`services/wasteland/krampusNotice.ts`).
 */
export const yardChampionRaiseAction = defineYardAction({
  schema: YardChampionRaiseSchema,
  run: async ({ save, body, now, em, user }) =>
    planChampionRaise(save, body.type, now, {
      korath: body.type === KORATH_TYPE && (await korathRaisable(em, user.userid)),
      krampus: body.type === OWNED_KRAMPUS_TYPE && (await krampusRaisable(em, user.userid)),
    }),
});

/**
 * `POST /bm/yard/champion/crystal` — spend one Monster Madness crystal on
 * Gorgo, Drull, Fomor, Korath or Krampus (type 7) the player owns (in the cage or frozen): his
 * next ability (`services/events/championCrystals.ts`). Refusals:
 * `409 notCrystalChampion`, `409 noCage` (no Champion Cage or Chamber),
 * `409 notOwned`, `409 noCrystal`, `409 allAbilities`.
 * The report: `{ type, abilities, crystals, hasChampion, rewards }`.
 */
export const yardChampionCrystalAction = defineYardAction({
  schema: YardChampionCrystalSchema,
  run: ({ save, body }) => {
    const spent = spendCrystal(save, body.type);
    return {
      report: {
        type: spent.type,
        abilities: spent.abilities,
        crystals: spent.crystals,
        hasChampion: spent.hasChampion,
        rewards: spent.rewards,
      },
      slices: { rewards: spent.rewards, ...(spent.champions && { champion: spent.champions }) },
    };
  },
});

/** `POST /bm/yard/champion/cancel-egg` — gone with the eggs (owner, 2026-10-28): `410 eggsRemoved`. */
export const yardChampionCancelEggAction = defineYardAction({
  schema: YardChampionSchema,
  run: () => {
    throw championCancelEggGoneErr();
  },
});

/** `POST /bm/yard/champion/feed` — feed the champion from housing (`monsters`) or with Shiny. */
export const yardChampionFeedAction = defineYardAction({
  schema: YardChampionFeedSchema,
  run: ({ save, body, now }) => ({ ...planChampionFeed(save, body.mode, now), questEvents: { feedChampion: 1 } }),
});

/** `POST /bm/yard/champion/evolve` — evolve to the next level now, for Shiny. */
export const yardChampionEvolveAction = defineYardAction({
  schema: YardChampionSchema,
  run: ({ save, now }) => planChampionEvolve(save, now),
});

/** `POST /bm/yard/champion/heal` — heal to full now, for Shiny. */
export const yardChampionHealAction = defineYardAction({
  schema: YardChampionTypedSchema,
  run: ({ save, body }) => planChampionHeal(save, body.type),
});

/** `POST /bm/yard/champion/rename` — name the champion. */
export const yardChampionRenameAction = defineYardAction({
  schema: YardChampionRenameSchema,
  run: ({ save, body }) => planChampionRename(save, body.name),
});

/** `POST /bm/yard/champion/juice` — refused: champions can no longer be juiced (`409 juiceDisabled`, owner 2026-10-28). */
export const yardChampionJuiceAction = defineYardAction({
  schema: YardChampionSchema,
  run: ({ save }) => planChampionJuice(save),
});

/** `POST /bm/yard/champion/forget` — wipe one Mode's habits (champion modes round 2). */
export const yardChampionForgetAction = defineYardAction({
  schema: YardChampionForgetSchema,
  run: ({ save, body }) => planChampionForget(save, body.type, body.stance),
});

/** `POST /bm/yard/champion/stance` — remember the Mode a champion attacks in (issue #220). */
export const yardChampionStanceAction = defineYardAction({
  schema: YardChampionStanceSchema,
  run: ({ save, body }) => planChampionStance(save, body.type, body.stance),
});
