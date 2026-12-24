import { CHAMPION_PROPS } from "../../../game-rules/combat/combatStatsData.js";
import { MOLOCH_RAID_RANKS } from "../../../game-rules/combat/specialMoves.js";
import type { WaveChampionGroup, WaveCreepGroup, WaveEventDefinition, WaveGroup } from "./waveTypes.js";

/**
 * Brukkarg's talk between his waves (owner, 24 Dec 2026, beta 13): after waves
 * 5, 10, 15 and 20 are beaten (`WaveEventDefinition.talkAfter`) the player
 * trash talks him or answers politely. Trash talk makes every wave until his
 * next talk harder ({@link harderGroup}); it pays nothing extra. Losing a
 * harder wave opens one more talk: keep them, or back to normal.
 *
 * The state is {@link WaveTalk}, kept in the run's own progress row
 * (`event_progress.data.talk`, `waveProgress.ts`), so a new run starts
 * normal. Everything here is pure; whoever writes the state holds the
 * player's main yard row locked (`waveFight.ts`, `waveLanding.ts`).
 *
 * An open talk always stands at "normal": only an answer turns the harder
 * waves on, so a player who closes it, reloads or leaves gets normal waves,
 * and the next wave's start shuts it ({@link talkAtStart}).
 */

/** The two answers. After a lost harder wave: "Bring it on!" is `trash`, "Go easy on me" is `polite`. */
export type WaveAnswer = "trash" | "polite";

export const isWaveAnswer = (value: unknown): value is WaveAnswer => value === "trash" || value === "polite";

/** What is kept of his last talk. */
export interface WaveTalk {
  /** The beaten wave this talk was after: his last talk, answered or passed by. */
  readonly at: number;
  /** The waves until his next talk are harder. */
  readonly harder: boolean;
  /** The harder wave just lost, while its own talk is open. */
  readonly lost?: number;
}

/** An open talk: after beaten wave `wave`, or after losing harder wave `wave`. */
export interface OpenWaveTalk {
  readonly kind: "beaten" | "lost";
  readonly wave: number;
}

interface TalkProgress {
  readonly beaten: number;
  readonly talk?: WaveTalk;
}
type TalkEvent = Pick<WaveEventDefinition, "talkAfter">;

/** The talk that rules the next wave: the last talk wave beaten, or 0 before the first. */
const talkWave = (event: TalkEvent, beaten: number): number => Math.max(0, ...(event.talkAfter ?? []).filter((wave) => wave <= beaten));

/** Whether the next wave is a harder one. A talk rules only up to the next one, so it never carries over. */
export const nextIsHarder = (event: TalkEvent, progress: TalkProgress): boolean => {
  const at = talkWave(event, progress.beaten);
  return at > 0 && progress.talk?.harder === true && progress.talk.at === at;
};

/** The talk waiting for an answer, or null. */
export const openTalk = (event: TalkEvent, progress: TalkProgress): OpenWaveTalk | null => {
  const at = talkWave(event, progress.beaten);
  if (at === 0) return null;
  if (at === progress.beaten && (progress.talk?.at ?? 0) < at) return { kind: "beaten", wave: at };
  const lost = progress.talk?.lost;
  if (progress.talk?.at === at && lost !== undefined && lost === progress.beaten + 1) return { kind: "lost", wave: lost };
  return null;
};

/** The state once the open talk on `wave` is answered, or null when no talk on that wave is open. */
export const talkAnswered = (event: TalkEvent, progress: TalkProgress, wave: number, answer: WaveAnswer): WaveTalk | null =>
  openTalk(event, progress)?.wave === wave ? { at: talkWave(event, progress.beaten), harder: answer === "trash" } : null;

/** The state as the next wave starts: an open talk is shut at normal. Null: nothing to write. */
export const talkAtStart = (event: TalkEvent, progress: TalkProgress): WaveTalk | null =>
  openTalk(event, progress) ? { at: talkWave(event, progress.beaten), harder: false } : null;

/** The state as harder wave `wave` is lost: normal, with its talk open. Null: not the next wave, nothing to write. */
export const talkAfterLoss = (event: TalkEvent, progress: TalkProgress, wave: number): WaveTalk | null => {
  const at = talkWave(event, progress.beaten);
  return at > 0 && wave === progress.beaten + 1 ? { at, harder: false, lost: wave } : null;
};

/** The stored state, or undefined for anything that is not one. */
export const readTalk = (raw: unknown): WaveTalk | undefined => {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { at, harder, lost } = raw as Record<string, unknown>;
  if (!Number.isInteger(at) || Number(at) < 1) return undefined;
  return { at: Number(at), harder: harder === true, ...(Number.isInteger(lost) && Number(lost) > 0 ? { lost: Number(lost) } : {}) };
};

/** The highest monster level and Monster Lab rank. */
export const TOP_MONSTER_LEVEL = 6;
export const TOP_LAB_RANK = 3;

/** One step up, held to `top`; never below where it stood. */
const stepUp = (value: number, top: number): number => Math.max(value, Math.min(top, value + 1));

const harderCreep = (group: WaveCreepGroup): WaveCreepGroup => {
  // Rank 0 leaves Balthazar and King Wormzer at Moloch's fixed ranks, so the step counts from there: a bare 1 would weaken them.
  const rank = group.rank > 0 ? group.rank : ((MOLOCH_RAID_RANKS as Readonly<Record<string, number>>)[group.monster] ?? 0);
  return { ...group, level: stepUp(group.level, TOP_MONSTER_LEVEL), rank: stepUp(rank, TOP_LAB_RANK) };
};

/** A champion's own top level: Krallen has 5, the others 6. */
const harderChampion = (group: WaveChampionGroup): WaveChampionGroup => ({
  ...group,
  level: stepUp(group.level, CHAMPION_PROPS[`G${group.guardian}`]?.props.health?.length ?? group.level),
});

/** A wave's group while the waves are harder: a monster +1 level and +1 Lab rank, a champion +1 level. */
export const harderGroup = (group: WaveGroup): WaveGroup => (group.kind === "creep" ? harderCreep(group) : harderChampion(group));
