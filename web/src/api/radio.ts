import { get, postJson } from "./http";
import type { ApiEnvelope } from "./types";

/** The Radio Tower's settings (server `controllers/radio/routes.ts`). A refusal is a 409 whose words are for the player. */
export const RADIO_KIND_IDS = ["attacks", "mail", "buildings", "friends", "monsters", "protection", "events"] as const;
export type RadioKind = (typeof RADIO_KIND_IDS)[number];

export interface RadioQuiet {
  readonly on: boolean;
  /** Minutes of the player's own day. */
  readonly from: number;
  readonly to: number;
}

export interface RadioView {
  readonly available: boolean;
  /** The connected Discord username, or null. */
  readonly discord: string | null;
  readonly on: boolean;
  readonly test: "none" | "sending" | "arrived" | "lost";
  readonly paused: "blocked" | "left" | null;
  readonly kinds: Readonly<Record<RadioKind, boolean>>;
  readonly daily: number;
  readonly dailyChoices: readonly number[];
  /** The day's last messages kept for attacks, by daily limit. */
  readonly kept: Readonly<Record<number, number>>;
  readonly sentToday: number;
  readonly quiet: RadioQuiet;
}

export interface RadioChange {
  readonly on?: boolean;
  readonly kinds?: Partial<Record<RadioKind, boolean>>;
  readonly daily?: number;
  readonly quiet?: RadioQuiet;
  readonly tz?: string;
}

type Answer = ApiEnvelope & { radio: RadioView };
const PATH = "/api/:apiVersion/player/radio";

export const radioApi = {
  read: async (): Promise<RadioView> => (await get<Answer>(PATH)).radio,
  change: async (change: RadioChange): Promise<RadioView> => (await postJson<Answer>(PATH, { ...change })).radio,
  /** Sends the test message (again). */
  test: async (tz: string): Promise<RadioView> => (await postJson<Answer>(`${PATH}/test`, { tz })).radio,
};
export type RadioApi = typeof radioApi;
