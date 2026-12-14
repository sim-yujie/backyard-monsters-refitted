import { adminGet, adminPost, type Envelope, type SuspiciousFlag, type SuspiciousResult } from "./api";

/**
 * The stronger bot checks' dashboard calls and report fields (owner,
 * 12 Dec 2026), apart from `api.ts` so the tab's other work merges cleanly.
 *
 *   GET  /api/:apiVersion/admin/botchecks   the on/off switches
 *   POST /api/:apiVersion/admin/botchecks   { scriptFlagBlock?, longDayChecks?, turnstile? }
 *
 * (server: `controllers/admin/botCheckSwitches.ts`). The scan's new parts
 * (`services/suspicious/checkTimes.ts`, `devices.ts`) are absent from scans
 * made before 12 Dec 2026.
 */

const ADMIN = "/api/:apiVersion/admin";

export interface BotCheckSwitches {
  /** A browser driven by a script cannot sign in (live game only). */
  scriptFlagBlock: boolean;
  /** A picture check after 12 hours of play in a day, then every 2 hours. */
  longDayChecks: boolean;
  /** The invisible Turnstile check while the game is open (record only). */
  turnstile: boolean;
}

export interface BotCheckSwitchPanel {
  switches: BotCheckSwitches;
  updatedAt: string | null;
  updatedBy: number | null;
  /** This server is the live game: the script-flag block can act here. */
  liveServer: boolean;
  /** This server has the invisible Turnstile widget's secret key (absent before part 2). */
  turnstileConfigured?: boolean;
}

export const fetchBotCheckSwitches = (): Promise<Envelope<BotCheckSwitchPanel>> => adminGet(`${ADMIN}/botchecks`);

export const changeBotCheckSwitches = (change: Partial<BotCheckSwitches>): Promise<Envelope<BotCheckSwitchPanel>> =>
  adminPost(`${ADMIN}/botchecks`, { ...change });

/** One player's picture checks raised in the scanned day. */
export interface CheckTimes {
  userid: number;
  raised: number;
  solved: number;
  wrong: number;
  /** Seconds from each check to its solve, oldest first (the last 30). */
  solveSecs: number[];
  medianSecs: number | null;
  fastestSecs: number | null;
  /** Rule -> checks it raised. */
  rules: Record<string, number>;
}

/** Devices and networks an account signed in from in the day. */
export interface AccountDevices {
  networks: number;
  devices: number;
  signIns: number;
  kinds: string[];
}

/** One player's invisible Turnstile results (record only). */
export interface TurnstileCounts {
  pass: number;
  fail: number;
  error: number;
  missing: number;
  notConfigured: number;
  /** Unix seconds of the last fail. */
  lastFailAt: number | null;
  lastCodes: string;
}

/** The scan's Turnstile part: the day's totals, each named player's counts, and players with fails. */
export interface TurnstileDay {
  totals: { players: number; pass: number; fail: number; error: number; missing: number; notConfigured: number };
  perAccount: Record<string, TurnstileCounts>;
  trouble: SuspiciousFlag[];
}

/** A player whose picture check answers had a robot-like cursor that day (beta 12). */
export interface RobotCursorFlag extends SuspiciousFlag {
  /** The worst score that day, 0-100. */
  score: number;
  /** The robot-like answers' replay ids, worst first. */
  replays: number[];
}

/** A scan with the 12 Dec 2026 parts, when it has them. */
export type ResultWithChecks = SuspiciousResult & {
  checks?: { times: CheckTimes[]; blocks: SuspiciousFlag[]; failed?: SuspiciousFlag[]; robotCursor?: RobotCursorFlag[] };
  turnstile?: TurnstileDay;
  devices?: { perAccount: Record<string, AccountDevices>; most: SuspiciousFlag[] };
};
