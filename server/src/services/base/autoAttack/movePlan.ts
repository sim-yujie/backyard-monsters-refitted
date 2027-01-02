/**
 * Smart Repeat attack's planner: which monsters to move in from the player's
 * other yards first. The rule is shared with the web client
 * (`web/src/game/autoAttack/rules/moves.ts`, copied by
 * `web/tools/sync-combat-rules.mjs`); this is the name the server knows it by.
 */
export {
  movesKey,
  planMoves,
  type Counts,
  type MovePlan,
  type MoveShort,
  type PlanYard,
  type SizeOf,
  type YardMove,
} from "../../../game-rules/autoAttack/moves.js";
