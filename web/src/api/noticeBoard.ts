import { actionKey, type YardActionResult, type YardStore } from "@/game/yard/YardStore";
import { post } from "./http";
import type { QuestsView } from "./quests";
import type { YardResponse } from "./types";

/**
 * The Notice Board's server side (beta 12, server
 * `controllers/yard/noticeBoardActions.ts`): one read that gathers what the
 * board's Today tab shows, and two small writes, all yard routes under
 * `/bm/yard/noticeboard/`.
 *
 * - `noticeboard/state {}` → {@link NoticeBoardReport}: the board's own
 *   record (whether to open by itself now, the keys seen), today's quests
 *   (the same view `quests/state` answers, picked for the day if it turned),
 *   "while you were away" and the unlocks not yet seen.
 * - `noticeboard/opened { auto }`: the board opened; `auto` = by itself, which
 *   writes today's UTC day so it does not open by itself again today.
 * - `noticeboard/seen { keys }`: poster keys the player has now seen (NEW
 *   marks, the button's count and glow).
 *
 * The claims stay on their own routes (`quests/login/claim`, `quests/claim`,
 * `quests/bonus/claim`); Korath's "seen" stays `/bm/inferno/korath/seen`.
 */

const BOARD_PATH = "/api/:apiVersion/bm/yard/noticeboard";

/** What a defender lost, whole positive amounts by resource. */
export type AwayLoot = Readonly<Partial<Record<"r1" | "r2" | "r3" | "r4", number>>>;

/** One attack on the player's main yard since their last visit (a defence replay row). */
export interface AwayAttack {
  /** The defence's id (`/defences/:id/replay`). */
  readonly id: number;
  /** Name and critter frozen at landing; `userid` null once their account is gone; `photo` their visible photo's upload number. */
  readonly attacker: {
    readonly name: string;
    readonly pic: string | null;
    readonly userid: number | null;
    readonly photo: number | null;
  };
  /** Unix seconds it landed. */
  readonly landedAt: number;
  /** The damage % this attack did, and the % it left the yard at. */
  readonly damageDone: number;
  readonly damageAfter: number;
  readonly loot: AwayLoot;
}

/** One build, upgrade or fortify that finished on the main yard since the last visit. */
export interface AwayBuild {
  readonly kind: "build" | "upgrade" | "fortify";
  /** The building's id in the yard (to select it). */
  readonly id: number;
  /** Building type. */
  readonly type: number;
  /** The level it reached (fortify: its fortify level). */
  readonly level: number;
  /** Unix seconds it finished. */
  readonly at: number;
}

/** "While you were away". */
export interface AwayView {
  /** Unix seconds the visit before this one ended; null on a first visit. */
  readonly since: number | null;
  /** Newest first, at most a handful. */
  readonly attacks: readonly AwayAttack[];
  /** Newest first, at most a handful. */
  readonly builds: readonly AwayBuild[];
}

/** One unlock the player has not been shown yet. Korath first; more kinds come later. */
export interface UnlockView {
  readonly id: "korath";
  /** Unix seconds it unlocked, when known. */
  readonly at: number | null;
}

/** The board's own record, as every board route answers it. */
export interface NoticeBoardMarks {
  /** Today's UTC day, `YYYY-MM-DD`. */
  readonly day: string;
  /**
   * Open by itself now: the first visit of this UTC day, the tutorial over
   * since before today (a brand-new player waits for their next day), and not
   * yet opened by itself today.
   */
  readonly autoOpen: boolean;
  /** Unix seconds the board was last opened (by itself or by hand); null before the first. */
  readonly openedAt: number | null;
  /** Poster keys the player has seen (`PosterSpec.newKey`). */
  readonly seen: readonly string[];
}

/** The board's read: its record, "while you were away" and the unlocks. */
export interface NoticeBoardView extends NoticeBoardMarks {
  /** The server's clock, unix s. */
  readonly now: number;
  readonly away: AwayView;
  readonly unlocks: readonly UnlockView[];
}

export interface NoticeBoardReport {
  readonly board: NoticeBoardView;
  readonly quests: QuestsView;
}

export interface NoticeBoardApi {
  state(): Promise<YardResponse<NoticeBoardReport>>;
  opened(auto: boolean): Promise<YardResponse<{ board: NoticeBoardMarks }>>;
  seen(keys: readonly string[]): Promise<YardResponse<{ board: NoticeBoardMarks }>>;
}

export const noticeBoardApi: NoticeBoardApi = {
  state: () => post<YardResponse<NoticeBoardReport>>(`${BOARD_PATH}/state`, {}),
  opened: (auto) => post<YardResponse<{ board: NoticeBoardMarks }>>(`${BOARD_PATH}/opened`, { auto: auto ? 1 : 0 }),
  seen: (keys) => post<YardResponse<{ board: NoticeBoardMarks }>>(`${BOARD_PATH}/seen`, { keys: JSON.stringify([...keys]) }),
};

export const NoticeBoardKey = {
  STATE: actionKey("noticeboard", "state"),
  OPENED: actionKey("noticeboard", "opened"),
  SEEN: actionKey("noticeboard", "seen"),
} as const;

export interface NoticeBoardActions {
  state(): Promise<YardActionResult<NoticeBoardReport>>;
  opened(auto: boolean): Promise<YardActionResult<{ board: NoticeBoardMarks }>>;
  seen(keys: readonly string[]): Promise<YardActionResult<{ board: NoticeBoardMarks }>>;
}

/** The routes through the store's one-at-a-time queue, which merges each answer. */
export const noticeBoardActions = (
  store: Pick<YardStore, "run">,
  api: NoticeBoardApi = noticeBoardApi,
): NoticeBoardActions => ({
  state: () => store.run({ key: NoticeBoardKey.STATE, send: () => api.state() }),
  opened: (auto) => store.run({ key: NoticeBoardKey.OPENED, send: () => api.opened(auto) }),
  seen: (keys) => store.run({ key: NoticeBoardKey.SEEN, send: () => api.seen(keys) }),
});
