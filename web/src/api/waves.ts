import type { RaidFight, RaidResult, RaidView } from "./raid";
import { get, postJson } from "./http";
import type { ApiEnvelope } from "./types";
import { RULES_STAMP, startStamped } from "./rulesStamp";

/**
 * The wave event on now (beta 10: Wild Monster Invasion, later Blitzkrieg,
 * Brukkarg War's waves and Christmas; server `services/events/waves/`).
 *
 *   GET  /api/:apiVersion/bm/events/wave       → { wave: WaveStatus | null }
 *   POST /api/:apiVersion/bm/events/wave/next  → { raid, fight, wave }
 *
 * "Next wave" answers as `/raid/start` does, so the raid scene plays it; it
 * lands through `/raid/finish`, whose result carries {@link WaveResult}.
 */

/** One monster of the next wave (`G1`-`G3` for a champion), for the preview. */
export interface WavePreviewGroup {
  readonly monster: string;
  readonly count: number;
}

export interface WaveStatus {
  /** The event's key (`wmi1`, `wmi2`). */
  readonly event: string;
  readonly title: string;
  /** The event's sentence (absent from an older server). */
  readonly text?: string;
  readonly run: string;
  /** Unix seconds the run ends. */
  readonly endsAt: number;
  readonly waves: number;
  readonly firstBonusWave: number;
  readonly beaten: number;
  readonly lost: number;
  /** The wave "Next wave" calls, or null once every wave is beaten. */
  readonly next: number | null;
  /** The next wave's monsters; empty for a bonus wave (a secret). */
  readonly preview: readonly WavePreviewGroup[];
  readonly size: number;
  /** The next wave is a harder one: the player trash talked Brukkarg. Absent from an older server. */
  readonly harder?: boolean;
  readonly prize: { readonly glimmers: number; readonly totemLevel?: number } | null;
  readonly totemType: number | null;
  readonly totemLevel: number;
  readonly banner: { readonly modern: string; readonly classic: string };
}

/** A landed wave, on the raid's result (`RaidResult.wave`). */
export interface WaveResult {
  readonly event: string;
  readonly run: string;
  readonly wave: number;
  readonly waves: number;
  readonly firstBonusWave: number;
  /** Absent from a result landed before it was sent. */
  readonly totemType?: number | null;
  readonly beaten: boolean;
  readonly surrendered: boolean;
  readonly next: number | null;
  readonly glimmers: number;
  readonly totem?: { readonly type: number; readonly level: number; readonly placed: boolean };
  /** This wave cleared the run (WMI's wave 30): a prize to pick waits. */
  readonly cleared?: true;
  /** Brukkarg talks and waits for an answer: after beating this wave, or losing it while it was harder. */
  readonly talk?: "beaten" | "lost";
  /** The next wave is a harder one. */
  readonly nextHarder?: true;
}

export interface WaveStatusResponse extends ApiEnvelope {
  readonly wave: WaveStatus | null;
}

export interface WaveNextResponse extends ApiEnvelope {
  readonly raid: RaidView;
  readonly fight: RaidFight;
  readonly wave: WaveStatus;
}

export const getWaveStatus = (): Promise<WaveStatusResponse> => get<WaveStatusResponse>("/api/:apiVersion/bm/events/wave");

/** Stamped like an attack start: an old page cannot call Brukkarg War's waves, whose catapult it would not show. */
export const nextWave = (): Promise<WaveNextResponse> => startStamped(postJson<WaveNextResponse>("/api/:apiVersion/bm/events/wave/next", { rules: RULES_STAMP }));

export type WaveAnswer = "trash" | "polite";

export interface WaveAnswerResponse extends ApiEnvelope {
  /** False when no talk on that wave was open (a repeat, a wave already started): nothing changed. */
  readonly taken: boolean;
  readonly wave: WaveStatus;
}

/**
 * The player's answer to Brukkarg after wave `wave` (owner, 24 Dec 2026):
 *
 *   POST /api/:apiVersion/bm/events/wave/answer  { run, wave, answer }
 *
 * The server decides and keeps it: `trash` makes the waves until his next talk harder.
 */
export const answerWaveTalk = (run: string, wave: number, answer: WaveAnswer): Promise<WaveAnswerResponse> =>
  postJson<WaveAnswerResponse>("/api/:apiVersion/bm/events/wave/answer", { run, wave, answer });

/** The calls the wave HUD makes, as one object a test can replace. */
export interface WaveApi {
  status(): Promise<WaveStatusResponse>;
  next(): Promise<WaveNextResponse>;
}

export const waveApi: WaveApi = { status: getWaveStatus, next: nextWave };

/** "Wave 7", "Bonus wave 1". */
export const waveName = (wave: number, firstBonusWave: number): string =>
  wave >= firstBonusWave ? `Bonus wave ${wave - firstBonusWave + 1}` : `Wave ${wave}`;

export interface WaveSurrenderResponse extends ApiEnvelope {
  readonly result: RaidResult;
}

/** Surrender: the wave lost, landing only the damage done up to `tick` (owner's pick A). */
export const surrenderWave = (id: string, tick: number): Promise<WaveSurrenderResponse> =>
  postJson<WaveSurrenderResponse>("/api/:apiVersion/bm/events/wave/surrender", { id, tick: Math.max(0, Math.floor(tick)) });
