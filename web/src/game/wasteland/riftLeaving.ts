import type { FrostChainLoadState } from "@/api/types";

/**
 * The everyday Frozen Wasteland's end (owner, 27 Dec 2026: "the wasteland
 * disappears into the snow after it is cleared"; server
 * `services/wasteland/everyday/`): the Ice Throne has fallen and Krampus is
 * the player's, so a squall comes over the portal, and when it clears there
 * is only a mound of snow, which sinks away. The drawing is `RiftSnow.ts`,
 * the playing `yard/plugins/riftLeaving.ts`.
 *
 * It plays when the load says so (`frostchain.leaving`), or on the very visit
 * Krampus is claimed ({@link noteKrampusClaimed}). The server is told only
 * once the portal is covered, and refuses before the claim; until it knows,
 * every visit plays it again.
 */

/** Said as the snow clears. */
export const WASTELAND_GONE_LINE = "The Frozen Wasteland is gone, buried in the snow.";

/** The scene's moments, seconds from its start. */
export interface LeavingTimes {
  /** The first snow reaches the portal. */
  readonly from: number;
  /** The portal is wholly covered: it goes here, unseen, and the server is told. */
  readonly covered: number;
  /** The squall begins to blow off. */
  readonly clearing: number;
  /** The air is clear: the mound is all that is left. */
  readonly clear: number;
  /** The mound has sunk away: the end. */
  readonly end: number;
}

export const LEAVING: LeavingTimes = { from: 1.2, covered: 5.5, clearing: 5.8, clear: 9, end: 12 };
/** For less motion or Low quality: a still cloud fades in over the portal and out again; no storm, no camera, no mound. */
export const LEAVING_CALM: LeavingTimes = { from: 0, covered: 1.5, clearing: 2, clear: 3.5, end: 3.5 };

const ramp = (t: number, from: number, to: number): number => (to <= from ? (t >= to ? 1 : 0) : Math.max(0, Math.min(1, (t - from) / (to - from))));

/** What shows at `t` seconds. */
export interface LeavingLook {
  /** The portal still stands (behind the snow). */
  readonly portal: boolean;
  /** How solid the portal is: whole until the squall is thick, then lost in it. */
  readonly solid: number;
  /** The squall coming in, 0 to 1 (all over the portal). */
  readonly gather: number;
  /** The squall blowing off, 0 to 1 (gone). */
  readonly blow: number;
  /** The mound of snow where it stood, 0 to 1 (its full height). */
  readonly drift: number;
  readonly over: boolean;
}

export const leavingLook = (t: number, times: LeavingTimes = LEAVING): LeavingLook => ({
  portal: t < times.covered,
  solid: 1 - ramp(t, times.from + (times.covered - times.from) * 0.55, times.covered),
  gather: ramp(t, times.from, times.covered),
  blow: ramp(t, times.clearing, times.clear),
  drift: Math.min(ramp(t, times.from + 0.6, times.covered - 0.8), 1 - ramp(t, times.clear, times.end)),
  over: t >= times.end,
});

/** Yards whose Krampus was claimed, and whose portal has gone, in this page: a yard opened again on the same load knows both. */
let claimedOn: string | null = null;
let goneFrom: string | null = null;

/** Krampus joined the player of the yard `baseid` on this visit: the portal may go now, not only on the next load. */
export const noteKrampusClaimed = (baseid: string | number): void => {
  claimedOn = String(baseid);
};

/** The portal of the yard `baseid` is under the snow. */
export const noteRiftGone = (baseid: string | number): void => {
  goneFrom = String(baseid);
};

export const resetRiftLeaving = (): void => {
  claimedOn = null;
  goneFrom = null;
};

/** Whether the portal of this load is to go now. The event's portal never is: it closes with its run. */
export const riftLeaves = (state: FrostChainLoadState | null, baseid: string | number): boolean =>
  state?.everyday === true && state.rift === true && !riftGone(state, baseid) && (state.leaving === true || claimedOn === String(baseid));

/** Whether this load's everyday portal went in this page already. */
export const riftGone = (state: FrostChainLoadState | null, baseid: string | number): boolean =>
  state?.everyday === true && goneFrom === String(baseid);
