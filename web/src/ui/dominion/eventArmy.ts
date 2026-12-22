import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, labAbility, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";

const MONSTERS = [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS];
/** Every event monster fights fully trained. */
export const LEVELS = Object.fromEntries(MONSTERS.map(({ id }) => [id, maxTrainingLevel(id)]));
export const RANKS = Object.fromEntries(MONSTERS.map(({ id }) => [id, labAbility(id)?.costs.length ?? 0]));
