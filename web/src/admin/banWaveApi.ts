import { adminGet, adminPost, type Envelope } from "./api";

/**
 * The bot ban wave's dashboard calls (patch 11.7, owner 13 Dec 2026;
 * server `controllers/admin/banWave.ts`, `services/suspicious/banWave.ts`):
 *
 *   GET  /api/:apiVersion/admin/banwave           the candidates and their signals
 *   POST /api/:apiVersion/admin/banwave           { userids, count }: bans the ticked players
 *   GET  /api/:apiVersion/admin/banwave/log       every wave ban, newest first
 *   POST /api/:apiVersion/admin/banwave/lift/:id  lifts one
 */

const ADMIN = "/api/:apiVersion/admin";

export type SignalKey = "noNote" | "robotBrowser" | "evenTiming" | "longDays" | "stillMouse" | "pictureChecks" | "noTurnstile";

export interface EvidenceDay {
  day: string;
  value: string;
  /** Looks like a bot that day. */
  hot: boolean;
}

export interface EvidenceRow {
  signal: SignalKey;
  label: string;
  summary: string;
  /** Newest first; only days the signal saw something. */
  days: EvidenceDay[];
  /** Set when some or all of the row's data could not be read (patch 11.8): unknown, not clean. */
  unavailable?: string;
}

export interface BanCandidate {
  userid: number;
  username: string;
  level: number | null;
  madeAt: string | null;
  noNoteDays: number;
  noNoteActions: number;
  signals: EvidenceRow[];
}

export interface BanWaveRule {
  minActions: number;
  minDays: number;
  windowDays: number;
  maxPerWave: number;
}

export interface BanWaveList {
  candidates: BanCandidate[];
  rule: BanWaveRule;
  /** The window's first day (UTC). */
  windowFrom: string;
  /** When this server first saw a game page that notes every write (the 11.7 release), ISO; null before. */
  noteSince: string | null;
}

export interface WaveOutcome {
  waveAt: string;
  banned: { userid: number; username: string }[];
  skipped: { userid: number; why: string }[];
}

export interface BanLogEntry {
  id: number;
  userid: number;
  username: string;
  waveAt: string;
  bannedBy: number;
  bannedByName: string | null;
  liftedAt: string | null;
  liftedBy: number | null;
  liftedByName: string | null;
  bannedNow: boolean;
  evidence: BanCandidate;
}

export const fetchBanWave = (): Promise<Envelope<BanWaveList>> => adminGet(`${ADMIN}/banwave`);

export const sendBanWave = (userids: number[]): Promise<Envelope<WaveOutcome>> =>
  adminPost(`${ADMIN}/banwave`, { userids, count: userids.length });

export const fetchBanLog = (): Promise<Envelope<{ bans: BanLogEntry[] }>> => adminGet(`${ADMIN}/banwave/log`);

export const liftWaveBan = (id: number): Promise<Envelope<{ lifted: true }>> => adminPost(`${ADMIN}/banwave/lift/${id}`, {});
