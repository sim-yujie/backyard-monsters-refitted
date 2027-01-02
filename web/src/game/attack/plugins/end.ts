import { planBook } from "@/game/autoAttack/planBook";
import { guideBus } from "@/game/guide/guideBus";
import { isPracticeCamp } from "@/game/guide/practiceBox";
import { practiceRetry } from "@/game/guide/practiceRetry";
import { LINES } from "@/game/guide/steps";
import { practiceEndBob } from "@/ui/guide/practiceEnd";
import {
  ATTACK_COUNTDOWN_SECONDS,
  DECLARE_WAR_COUNTDOWN_SECONDS,
  RETREAT_GRACE_SECONDS,
  VICTORY_THRESHOLD,
} from "@/game/combat/rules";
import { saveAttack } from "@/api/base";
import {
  descentLandingOf,
  playerLandingOf,
  tribeLandingOf,
  pitLandingOf,
  type DescentLanding,
  type InfernoAmounts,
} from "@/api/inferno";
import { ApiError, NetworkError, getAuthToken } from "@/api/http";
import { declineTakeover, getTakeoverQuote, takeOverCell, type TakeoverPayment } from "@/api/maproom";
import type {
  AttackSavePayload,
  BaseSaveResponse,
  LandedBattle,
  TakeoverGrantOffer,
  TakeoverQuoteResponse,
} from "@/api/types";
import { ATTACK_PLUGINS, type AttackMounts, type AttackPlugin } from "@/game/attack/attackPlugins";
import { buildAttackSave, describeOutcome, eventYardOutcome, forKeepalive, summariseAttack, type AttackSummary } from "@/game/attack/attackSave";
import { tellAttackLeft } from "@/game/attack/tellAttackLeft";
import { combatKind } from "@/game/attack/AttackSession";
import { fromInfernoYard, type AttackTarget } from "@/game/attack/attackTarget";
import type { ResourceAmounts } from "@/game/combat/rules";
import { playDescentResult } from "@/game/inferno/descentResult";
import { RETURN_HOME } from "@/game/inferno/descentText";
import { tribeOutcome } from "@/game/inferno/tribeMap";
import { PIT_RETURN, pitOutcome } from "@/game/inferno/pitText";
import { setMapFocus } from "@/game/maproom/mapFocus";
import { takeoverGrantOf, type TakeoverKind } from "@/game/maproom/takeover";
import { INFERNO_YARD, MAIN_YARD, outpostTarget } from "@/game/yard/ownYards";
import { eventYardLandedOf } from "@/api/eventYards";
import { noteEventYardLanded } from "@/game/eventYards/eventYardAttack";
import { eventYardResult } from "@/ui/eventYards/yardEventUi";
import { answerFrostmaw, wastelandLandedOf, type WastelandLanded } from "@/api/wastelandAttack";
import { frostmawSaying, landingMoment } from "@/game/raid/frostmawVoice";
import { yardWeakenedLines } from "@/game/raid/frostmawLines";
import { frostmawDialogue } from "@/ui/frostmaw/frostmawDialogue";
import { HELD_TITLE, heldSummary, heldWords, isWastelandHelp } from "@/game/wasteland/helperCap";
import { noteWastelandLanded } from "@/game/wasteland/wastelandAttack";
import { monsterName } from "@/ui/attack/ArmyPanel";
import { EndAttackPanel, type SaveFailure, type SavedInfo } from "@/ui/attack/EndAttackPanel";
import { EndTakeoverOffer } from "@/ui/attack/EndTakeoverOffer";
import { planMissedText, type PlanMissedReason } from "@/ui/attack/autoAttackText";

/**
 * Attack-scene plugin for the "end" work package (issue #32, WP6).
 *
 * Two jobs. When the session ends — destroyed, exhausted, expired or a
 * retreat, all decided by `AttackSession` itself — build the final save from
 * it, send it exactly once, and show the {@link EndAttackPanel} over the
 * yard while it goes (§F6). And while the attack runs, warn a margin before
 * the server's save window closes (§7, Q2; {@link saveWindowSeconds}): the
 * window is wall time from the attack load, not battle time, so the check is
 * on the clock here rather than on the session's countdown — at 2x the two
 * disagree.
 *
 * The save is sent once per attack. A success clears the defender's
 * `attackid` and ends the server's session, so a second send could only be
 * refused; the guard here is what makes a retry safe, because a retry is
 * offered only after a failure.
 *
 * Leaving the attack screen ends the attack (issue #138): a reload, a closed
 * tab or browser Back (`pagehide`), or the scene being torn down by in-app
 * navigation or a sign-out. A hidden tab — another tab, a minimised window, a
 * locked phone — is not leaving and ends nothing (owner, #138); the page is
 * still there and the player may come back to it. The session ends where it
 * stands (`AttackSession.leave`) and the save goes as a keepalive request,
 * which the browser lets finish after the page is gone, exactly once. If the
 * ordinary save was already on its way, the keepalive copy is sent too, since
 * a closing page cuts an ordinary request off; the server lands whichever
 * arrives first and refuses the other (`baseSave.ts`, the final lock). An
 * attack with nothing dropped still saves nothing (#79); the server is only
 * told it is over ({@link tellAttackLeft}), so the yard is free at once
 * (owner, 28 Dec 2026). A keepalive that
 * never arrives is covered by the server finishing the attack from its last
 * checkpoint (`server/src/services/base/finaliseAttack.ts`).
 *
 * A save that cannot reach the server is sent again by itself once the
 * connection is back ({@link RESEND_WAITS_MS}); the attack's window is the time
 * it has. Past it the server has landed the attack from its last checkpoint,
 * the save is answered with that landing, and the panel shows it in place of
 * the screen's own battle.
 *
 * The save goes the moment the attack ends; the panel waits until the screen
 * has caught up (#148). A winning bomb ends the battle on the tick it is fired,
 * while its particles take a few seconds to fall: the panel opens once the
 * battle layer says the rain is down (`AttackMounts.presentation`), or after
 * {@link END_PANEL_MAX_WAIT_MS} whatever it says, and shows the save's
 * progress as it stands by then.
 *
 * A saved attack that destroyed a Map Room 2 camp, or a player outpost whose
 * save came back with a `takeovergrant`, gets a takeover offer on the panel
 * (issue #82, {@link EndTakeoverOffer}). On an outpost the offer is the
 * attacker's one chance: leaving the panel without choosing turns it down,
 * best effort. Return to map and in-app navigation send the decline as an
 * ordinary request, a closing page as a keepalive one (`pagehide`), and if
 * neither arrives the server lets the chance expire. Return to map opens the
 * map on the target's cell (`mapFocus.ts`). Taking the offer skips the map
 * entirely (owner, 2026-10-07, issue #333): it opens straight on the new
 * outpost's yard with Flash's "Veni, Vidi, Vici!" and, while the outpost
 * still holds only its core, the Starter Kit shop already open.
 */

/** The spare time the server gives an attack beyond its own length (`server/.../attackWindow.ts`). */
export const SAVE_WINDOW_SPARE_SECONDS = 60;
/**
 * How long the server accepts this attack's save, from the attack load: the
 * attack's countdown, the retreat grace after it and a spare minute — 480 s,
 * or 600 s under Declare War (owner, 4 Nov 2026).
 */
export const saveWindowSeconds = (declareWar: boolean): number =>
  (declareWar ? DECLARE_WAR_COUNTDOWN_SECONDS : ATTACK_COUNTDOWN_SECONDS) +
  RETREAT_GRACE_SECONDS +
  SAVE_WINDOW_SPARE_SECONDS;
/** How early to warn (§7, Q2's "short margin"). */
export const WINDOW_MARGIN_SECONDS = 30;
/** The longest the end panel waits for the screen to catch up (#148). */
export const END_PANEL_MAX_WAIT_MS = 6000;
/**
 * How long a save the connection lost waits before it goes again, each try
 * waiting longer; `online` sends it at once.
 */
export const RESEND_WAITS_MS: readonly number[] = [5_000, 10_000, 20_000, 30_000];
/** How long past the window a lost save is still sent again by itself: by then the server has landed the attack. */
const RESEND_PAST_WINDOW_SECONDS = 180;
/** How often the wait looks again. */
const END_PANEL_POLL_MS = 100;

/** Where the save stands, for a panel that opens after it started (#148). */
type SaveShown =
  | { readonly kind: "saving" }
  | {
      readonly kind: "saved";
      readonly protectedUntil: number | null;
      readonly now: number;
      readonly credited: ResourceAmounts | null;
      /** The takeover the panel offers, when the attack earned one. */
      readonly takeover: TakeoverChance | null;
      /**
       * A Moloch tribe's or an Inferno player's landing (WP 2.10, 3.5): its
       * result, loot taken, a tribe's comeback and the purse after.
       */
      readonly inferno?: {
        readonly result: NonNullable<SavedInfo["result"]>;
        readonly taken: ResourceAmounts;
        readonly backAt: number | null;
        readonly purse: InfernoAmounts;
      };
      /** A Descent fight the server's battle overruled: its outcome and the saved line's words. */
      readonly result?: NonNullable<SavedInfo["result"]>;
      readonly note?: string;
      /** The figures the server landed without this page, in place of the screen's. */
      readonly landed?: Partial<AttackSummary>;
      /** Why the attack saved no Repeat plan: a warning line under the saved line (patch 8.3). */
      readonly warn?: string;
    }
  | { readonly kind: "failed"; readonly failure: SaveFailure }
  | { readonly kind: "pending"; readonly message: string }
  | { readonly kind: "unsent" };

const showOn = (panel: EndAttackPanel, shown: SaveShown): void => {
  switch (shown.kind) {
    case "saving":
      panel.setSaving();
      return;
    case "saved":
      panel.setSaved({
        protectedUntil: shown.protectedUntil,
        now: shown.now,
        credited: shown.credited,
        ...(shown.result ? { result: shown.result } : {}),
        ...(shown.note ? { note: shown.note } : {}),
        ...(shown.landed ? { landed: shown.landed } : {}),
        ...(shown.warn ? { warn: shown.warn } : {}),
        ...(shown.inferno
          ? { result: shown.inferno.result, taken: shown.inferno.taken, backAt: shown.inferno.backAt }
          : {}),
      });
      return;
    case "failed":
      panel.setFailed(shown.failure);
      return;
    case "pending":
      panel.setPending(shown.message);
      return;
    case "unsent":
      panel.setNothingSent();
      return;
  }
};

/** A takeover the saved attack made possible (issue #82). */
export interface TakeoverChance {
  readonly kind: TakeoverKind;
  /** The save's grant; a player outpost's one chance. */
  readonly grant: TakeoverGrantOffer | null;
}

/**
 * Whether the saved attack offers a takeover: a Map Room 2 player outpost
 * whose save came back with the attacker's grant, or a Map Room 2 camp left
 * destroyed (`destroyed`, 90% or more). Map Room 1 has no takeover.
 */
export const takeoverChanceOf = (
  target: AttackTarget,
  response: BaseSaveResponse,
  payload: AttackSavePayload | null,
): TakeoverChance | null => {
  if (!target.cell || (target.mapversion ?? 2) !== 2) return null;
  if (target.kind === "outpost") {
    const grant = takeoverGrantOf(response, target.baseid);
    return grant ? { kind: "outpost", grant } : null;
  }
  if (target.kind !== "wild") return null;
  const destroyed = typeof response.destroyed === "number" ? response.destroyed : payload?.destroyed;
  return Number(destroyed) === 1 ? { kind: "camp", grant: null } : null;
};

/** The takeover routes the offer calls (issue #82). */
export interface TakeoverCalls {
  readonly quote: (baseid: string) => Promise<TakeoverQuoteResponse>;
  readonly takeOver: (baseid: string, payment: TakeoverPayment) => Promise<unknown>;
  readonly decline: (
    baseid: string,
    options: { keepalive?: boolean; token?: string | null },
  ) => Promise<{ protectedUntil?: number }>;
}

const TAKEOVER_CALLS: TakeoverCalls = {
  quote: getTakeoverQuote,
  takeOver: takeOverCell,
  decline: (baseid, options) => declineTakeover(baseid, options),
};

/** What the plugin needs that it would otherwise take from the app. */
export interface EndPluginDeps {
  readonly save?: (payload: AttackSavePayload) => Promise<BaseSaveResponse>;
  /**
   * The save sent as the page goes. A keepalive `saveAttack`, slimmed to fit
   * (`forKeepalive`), with the token as it was when the attack opened — a
   * sign-out clears the live one before the scene is torn down.
   */
  readonly saveOnLeave?: (payload: AttackSavePayload, token: string | null) => Promise<BaseSaveResponse>;
  /** Tells the server the attack is over with nothing to save; the real route by default. */
  readonly tellLeft?: (target: AttackTarget, token: string | null) => Promise<void>;
  /** Where `pagehide` is heard; the page by default. */
  readonly page?: { readonly window: Window };
  /** Wall-clock milliseconds; `Date.now` by default. */
  readonly now?: () => number;
  /** Display names for the attack report; the army panel's table by default. */
  readonly nameOf?: (id: string) => string;
  /** The takeover routes; the real ones by default. */
  readonly takeover?: TakeoverCalls;
  /** Sends the player's answer to Frostmaw after a Wasteland attack; the real route by default. */
  readonly answerFrostmaw?: typeof answerFrostmaw;
  /** The guided start's free retry from a lost practice attack; the real routes by default. */
  readonly practiceRetry?: typeof practiceRetry;
}

/**
 * The refusal reasons a retry cannot fix: the attack-binding ones
 * (`docs/server-api.md` "Attack session binding"), a bomb the attacker could
 * not have fired (`bombSpend`, issue #90) and a result the server's replay does
 * not bear out (`replayMismatch`, issue #23) and a fling fuller than the
 * Flinger holds (`flingOverRoom`), which the same payload would hit again.
 */
const FINAL_REASONS = new Set([
  "expired",
  "no-session",
  "wrong-attacker",
  "stale-attack",
  "bombSpend",
  "replayMismatch",
  // A fling fuller than the Flinger holds (`attackFlingOverRoomErr`): only an edited game sends one.
  "flingOverRoom",
  "finalising",
]);

/** The refusal's `reason`, when the error carries one. */
const bindingReason = (error: ApiError): string | null => {
  const data = error.details?.data;
  if (typeof data !== "object" || data === null) return null;
  const reason = (data as { reason?: unknown }).reason;
  return typeof reason === "string" ? reason : null;
};

/**
 * How long a Map Room 1 tribe attack waits before sending its save again after
 * the server's replay ran past its deadline (issue #23).
 */
export const REPLAY_RESEND_DELAY_MS = 4_000;

/** The panel's words while the server works the result out. */
export const PENDING_MESSAGE = "The server is still working out the result. It will reach your map shortly.";
export const PENDING_RESEND_MESSAGE = "The server is still working out the result. Trying again in a few seconds…";

/** A landed Inferno player attack's heading: Flash's `popup_attackended_title` (WP 3.5). */
export const PLAYER_RESULT_TITLE = "Attack Ended";

export const PENDING_GAVE_UP: SaveFailure = {
  message: "The server could not work out the result in time, so it was not saved.",
  canRetry: true,
};

/**
 * The server took the save but its replay ran past the deadline
 * (`attackResultPendingErr`, reason `replayTimeout`, issue #23, C5): nothing
 * was written yet.
 */
export const isReplayPending = (caught: unknown): boolean =>
  caught instanceof ApiError && bindingReason(caught) === "replayTimeout";

/**
 * The panel's words when the server's replay of the battle did not bear the
 * save out (`attackReplayRejectedErr`, reason `replayMismatch`, issue #201).
 * Nothing was written then, but the attack is not lost: the server lands its
 * own replay of it from the last checkpoint (the finaliser), on Map Room 2 and
 * on every yard with no row alike: a Map Room 1 tribe, a Descent yard, a
 * Moloch tribe (`finaliseRowlessAttack.ts`, owner 2 Nov 2026). The panel
 * used to tell a Descent attacker "Nothing from this attack was saved" while
 * the finaliser spent their monsters and moved the Descent on (Max, 12 Nov
 * 2026). A Descent save is no longer refused for this: the server lands its
 * own full battle and says so ({@link SERVER_RESULT_USED}; owner, 12 Nov 2026).
 */
export const REPLAY_MISMATCH_MESSAGE =
  "The server replayed this battle and got a different result from your screen, so it did not take this one.";
export const REPLAY_MISMATCH_SETTLES = "It will settle the attack from its own replay in a few minutes.";

/**
 * The saved line of a Descent attack whose save the server's battle overruled
 * (`descent.overruled`): it landed the server's whole fight, not the screen's
 * (owner, 12 Nov 2026), so the panel shows the server's outcome too.
 */
export const SERVER_RESULT_USED = "Your screen and the server disagreed, so the server's result was saved.";

/** The saved line when the server landed the attack before this page's result came. */
export const LANDED_WITHOUT_YOU = "The battle had already ended when your result arrived. This is what counted.";
/** And when it could not work the battle out. */
export const CALLED_OFF = "The server could not work out this battle, so it was called off. The monsters you sent are gone.";

/** The end panel's figures for an attack the server landed without this page. */
export const landedFigures = (landed: LandedBattle, own: AttackSummary): Partial<AttackSummary> => {
  const loot = amountsOf(landed.loot) ?? { r1: 0, r2: 0, r3: 0, r4: 0 };
  return {
    damagePercent: landed.damage ?? 0,
    buildingsDestroyed: landed.felled,
    monstersSent: landed.sent,
    monstersBorn: landed.born,
    monstersLost: landed.lost,
    champions: landed.champions.map(({ t, hp }) => ({ t, hp, l: own.champions.find((champion) => champion.t === t)?.l ?? 1 })),
    loot,
    lootTaken: loot,
  };
};

/** Turns a failed save into what the panel says (§4.7). */
export const describeSaveFailure = (caught: unknown): SaveFailure => {
  if (caught instanceof NetworkError) {
    return { message: "Could not reach the server to save the result.", canRetry: true };
  }
  if (caught instanceof ApiError) {
    const reason = bindingReason(caught);
    if (reason === "expired") {
      return {
        message:
          "This attack expired before it could be saved: the server accepts a result " +
          `for ${saveWindowSeconds(false) / 60} minutes after an attack starts.`,
        canRetry: false,
      };
    }
    if (reason === "replayMismatch") {
      return { message: `${REPLAY_MISMATCH_MESSAGE} ${REPLAY_MISMATCH_SETTLES}`, canRetry: false };
    }
    // The yard's row went while the attack ran (a camp that regrew): the
    // server's words say so, and a retry would meet the same answer.
    if (reason === "baseGone") return { message: caught.message, canRetry: false };
    if (reason && FINAL_REASONS.has(reason)) {
      return { message: `The server refused the result: ${caught.message}`, canRetry: false };
    }
    return { message: `The result was not saved: ${caught.message}`, canRetry: true };
  }
  return {
    message: caught instanceof Error ? `The result was not saved: ${caught.message}` : "The result was not saved.",
    canRetry: true,
  };
};

/**
 * What the server banked of the loot (`lootcredited`, issue #166): the
 * battle's take cut to the room in the attacker's storage. Null when the
 * response does not say.
 *
 * A Descent attack's answer has none: what its landing put in the Inferno
 * purse is the `descent` block's `loot` (WP 1.12), the figure its battle
 * report shows, so the end panel shows that one (Inferno WP 1.13).
 */
export const creditedOf = (response: BaseSaveResponse, descent = false): ResourceAmounts | null => {
  const value: unknown = descent ? descentLandingOf(response)?.loot : response.lootcredited;
  return amountsOf(value);
};

/** Four whole amounts from an answer's loot block; null when it is not one. */
const amountsOf = (value: unknown): ResourceAmounts | null => {
  if (typeof value !== "object" || value === null) return null;
  const read = (key: string): number => {
    const amount = Number((value as Record<string, unknown>)[key]);
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  };
  return { r1: read("r1"), r2: read("r2"), r3: read("r3"), r4: read("r4") };
};

/**
 * What a player attack's own battle took, as far as the defender paid for it
 * (WP 3.5). The defender's loss (`player.loot`) can be more than the attacker
 * took (the surface loot rule, `attackLoot.ts`), so it is no measure of what
 * the purse had no room for.
 */
const playerTaken = (defenderLost: ResourceAmounts, took: ResourceAmounts): ResourceAmounts => ({
  r1: Math.min(defenderLost.r1, took.r1),
  r2: Math.min(defenderLost.r2, took.r2),
  r3: Math.min(defenderLost.r3, took.r3),
  r4: Math.min(defenderLost.r4, took.r4),
});

/** The defender's protection expiry from the save's envelope, if it has one. */
const protectedUntilOf = (response: BaseSaveResponse): number | null => {
  const value = (response as { protected?: unknown }).protected;
  return typeof value === "number" ? value : null;
};

export const createEndPlugin = (deps: EndPluginDeps = {}): AttackPlugin => {
  const save = deps.save ?? saveAttack;
  const saveOnLeave =
    deps.saveOnLeave ??
    ((payload: AttackSavePayload, token: string | null) =>
      saveAttack(forKeepalive(payload), { keepalive: true, token }));
  const now = deps.now ?? (() => Date.now());
  const nameOf = deps.nameOf ?? monsterName;
  const tellLeft = deps.tellLeft ?? tellAttackLeft;
  const takeoverCalls = deps.takeover ?? TAKEOVER_CALLS;

  return (mounts: AttackMounts) => {
    const { session, target, modal, notices, goToMap, goToOutpost, presentation, creditLoot } = mounts;
    const page = deps.page ?? { window };
    const mountedAt = now();
    const token = getAuthToken();
    let warned = false;
    let ended = false;
    let saved = false;
    let inFlight = false;
    /** The player is leaving the screen: the end in progress is theirs. */
    let leaving = false;
    /** The keepalive save has gone; it goes once. */
    let sentOnLeave = false;
    let panel: EndAttackPanel | null = null;
    let payload: AttackSavePayload | null = null;
    /** The save's state, for the panel now or once it opens. */
    let shown: SaveShown | null = null;
    /** The wait for the screen to catch up before the panel opens. */
    let waiting: number | null = null;
    let tornDown = false;
    /** The takeover offer, once a save has earned one. */
    let offer: EndTakeoverOffer | null = null;
    /** The banked loot has gone onto the HUD; it goes once. */
    let credited = false;
    /** A tribe attack's save has been sent again after a replay timeout; once. */
    let resent = false;
    /** The wait before a save the connection lost goes again, and how many there have been. */
    let resendTimer: number | null = null;
    let resends = 0;
    /** The server has been told the attack is over with nothing to save; once. */
    let toldLeft = false;
    /**
     * Moloch's Descent (Inferno WP 1.13): like a Map Room 1 tribe, its way
     * out is home to the main yard, where Flash returned after it, with
     * Moloch's word on the fight over the panel first.
     */
    const descent = target.descentYard !== undefined;
    let stopDescentResult: (() => void) | null = null;
    /**
     * A Map Room 1 tribe's timed-out save is sent again once: the server's
     * finaliser would land it only from the last checkpoint, a few seconds
     * behind the end (`docs/server-api.md` "Yards with no row"); a Map Room 2
     * attack is left to that finaliser.
     */
    /**
     * A Moloch tribe from the Inferno map (WP 2.10): its result is in the
     * landing's `tribe` block, and its ways out
     * are the Inferno map (the scene's `goToMap`) and, Flash's Return Home,
     * the Inferno yard.
     */
    const infernoTribe = target.infernoTribe === true;
    /**
     * Another player's Inferno yard (WP 3.5): its result is in the landing's
     * `player` block and its ways out are a tribe's. It counts once started
     * (owner, 27 Oct), so it is saved even with nothing flung: a save that
     * never came would cost the whole army once the server closes it.
     */
    const infernoPlayer = target.infernoPlayer === true;
    const isTribe = combatKind(target) === "tribe" || descent || infernoTribe;
    const inferno = combatKind(target) === "inferno";
    /** The tribe's purse after the landing has gone onto the HUD; it goes once. */
    let pursed = false;

    /**
     * The HUD takes the banked loot when the panel shows a landed save (#168),
     * so both read the same amounts; before that it keeps the attack's pool.
     * An Inferno fight's loot goes to the Inferno purse, not to the main
     * yard's pool the HUD shows here.
     */
    const creditHud = (): void => {
      // A tribe's or a player's HUD shows the Inferno purse: the landing's total is what it now holds.
      if (fromInfernoYard(target) && !pursed && panel && shown?.kind === "saved" && shown.inferno) {
        pursed = true;
        mounts.showResources({ ...shown.inferno.purse });
      }
      if (inferno || credited || !panel || shown?.kind !== "saved" || !shown.credited) return;
      credited = true;
      creditLoot(shown.credited);
    };

    /** Opens the map on the target's cell. */
    const returnToMap = (): void => {
      // A Brukkarg event yard is on no map: home, where its prizes show.
      // A Frozen Wasteland yard: home too, where its map opens again.
      if (descent || target.eventYard || target.wasteland) {
        goToOutpost(MAIN_YARD);
        return;
      }
      if (target.cell && (target.mapversion ?? 2) === 2) setMapFocus({ cell: target.cell, open: true });
      goToMap();
    };

    /**
     * A takeover just won: off to the new outpost's yard, Flash's "Veni,
     * Vidi, Vici!" and the Starter Kit shop waiting there, instead of the map
     * (owner, 2026-10-07; previously `returnToMap(takenOver)` opened the map
     * on the outpost's cell — issue #333 moved that hop to the yard itself).
     */
    const enterNewOutpost = (kind: TakeoverKind, baseid: string, cell: AttackTarget["cell"]): void => {
      if (cell) {
        goToOutpost({ ...outpostTarget(baseid, cell), takenOver: { kind, name: target.name } });
        return;
      }
      // No cell to open the yard on (should not happen: takeoverChanceOf requires one) — fall back.
      goToMap();
    };

    const offerTakeover = (chance: TakeoverChance): void => {
      if (offer || tornDown || leaving) return;
      offer = new EndTakeoverOffer({
        kind: chance.kind,
        baseid: target.baseid,
        name: target.name,
        grant: chance.grant,
        quote: takeoverCalls.quote,
        takeOver: takeoverCalls.takeOver,
        decline: (baseid, options) => takeoverCalls.decline(baseid, { ...options, token }),
        modal,
        onTaken: () => enterNewOutpost(chance.kind, target.baseid, target.cell),
        now: () => now() / 1000,
      });
      panel?.setExtra(offer.element);
    };

    /** What the attack did for a Brukkarg event (`eventyard`), shown under the result. */
    let eventExtra: HTMLElement | null = null;
    const show = (next: SaveShown): void => {
      shown = next;
      if (panel) showOn(panel, next);
      if (panel && eventExtra) panel.setExtra(eventExtra);
      creditHud();
      if (next.kind === "saved" && next.takeover) offerTakeover(next.takeover);
    };

    /**
     * Moloch's word on a landed Descent attack, once. It waits for the end
     * panel: the save often lands while the fight is still settling, and a
     * popup opened then would sit under the panel mounted after it.
     */
    let descentLanded: DescentLanding | null = null;
    const playDescent = (response?: BaseSaveResponse): void => {
      if (response && descent) descentLanded = descentLandingOf(response);
      if (!descentLanded || !panel || stopDescentResult || tornDown || leaving) return;
      stopDescentResult = playDescentResult(modal, target.descentYard!, descentLanded, () => goToOutpost(INFERNO_YARD));
    };

    /**
     * Frostmaw's word on a landed Frozen Wasteland attack, once (owner, 12 Dec
     * 2026: "after a battle is completed just like moloch's lines in the
     * descent yards"): Moloch's popup with his face and line, over the end
     * panel once both the landing and the panel are there.
     */
    let wastelandLanded: WastelandLanded | null = null;
    let stopFrostmaw: (() => void) | null = null;
    const playWasteland = (landed?: WastelandLanded | null): void => {
      if (landed) wastelandLanded = landed;
      if (!wastelandLanded || !panel || stopFrostmaw || tornDown || leaving) return;
      const landedNow = wastelandLanded;
      // The player's answer (owner, 13 Dec 2026): the server decides what it does (trash talk: the next
      // yard is angry). A failed send changes nothing on screen: the battle is over either way.
      const attackid = landedNow.attackid ?? Number(target.load?.attackid);
      const send = deps.answerFrostmaw ?? answerFrostmaw;
      const onAnswer = (pick: "trash" | "polite"): void => {
        if (!Number.isSafeInteger(attackid) || attackid <= 0) return;
        send(landedNow.baseid, attackid, pick).catch((err: unknown) => console.warn("Frostmaw's answer was not sent", err));
      };
      const moment = landingMoment(landedNow);
      const saying = frostmawSaying(moment);
      // A helper's line names the caller (owner, 13 Dec 2026).
      const named = moment === "yardWeakened" ? { ...saying, lines: yardWeakenedLines(target.wasteland?.ownerName) } : saying;
      const popup = frostmawDialogue(modal, named, onAnswer);
      stopFrostmaw = () => popup.close();
    };

    /**
     * Why the attack saved no Repeat plan, or null: the server says the camp
     * was already damaged (patch 8.2), or a Map Room 2 camp was bombed with no
     * monster and no champion flung (the server keeps a plan from any fling,
     * a champion's too: `planFromFought`). An attack that did nothing at all
     * says nothing (patch 8.3, owner's B).
     */
    const planMissed = (response: BaseSaveResponse): string | null => {
      const mr2Camp = target.kind === "wild" && !!target.cell && (target.mapversion ?? 2) === 2 && !infernoTribe && !descent;
      let reason: PlanMissedReason | null = null;
      if (response.repeatplan === "camp-damaged") reason = "camp-damaged";
      else if (mr2Camp && session.hasActed()) {
        const summary = summariseAttack(session);
        if (summary.monstersSent === 0 && summary.champions.length === 0) reason = "no-monsters";
      }
      return reason ? planMissedText(reason, target.name, target.campLevel ?? null) : null;
    };

    /** The panel's saved state for a response. A grant's outpost is not protected yet. */
    const savedFrom = (response: BaseSaveResponse): SaveShown => {
      playDescent(response);
      if (response.repeatsaved) planBook().take(response.repeatsaved);
      // A Brukkarg event yard's landing has the last word on its Town Hall (beta 12 playtest: the screen
      // said "still stands" over the server's "4 of 5 yards wrecked" after a fight on carried damage).
      let yardLanded: ReturnType<typeof eventYardLandedOf> = null;
      if (target.eventYard) {
        yardLanded = eventYardLandedOf(response);
        noteEventYardLanded(yardLanded);
        if (yardLanded) eventExtra = eventYardResult(yardLanded, target.eventYard.event);
      }
      let held: SavedInfo["result"] = null;
      if (target.wasteland) {
        const landed = wastelandLandedOf(response);
        noteWastelandLanded(landed);
        playWasteland(landed);
        // A helper's attack held at 89% (owner, 13 Dec 2026): the server's word on what the yard keeps.
        if (landed?.capped) held = { title: HELD_TITLE, outcome: heldWords(landed.damage, target.wasteland?.ownerName), tone: "neutral", damage: landed.damage };
      }
      const takeover = takeoverChanceOf(target, response, payload);
      const landing = infernoTribe ? tribeLandingOf(response) : null;
      const player = infernoPlayer ? playerLandingOf(response) : null;
      const descentLanding = descent ? descentLandingOf(response) : null;
      const overruled = descentLanding?.overruled === true ? descentLanding : null;
      const none = { r1: 0, r2: 0, r3: 0, r4: 0 };
      const missed = planMissed(response);
      const late = response.landedbattle;
      const figures = late ? landedFigures(late, summariseAttack(session)) : null;
      return {
        kind: "saved",
        protectedUntil: takeover?.grant ? null : protectedUntilOf(response),
        now: now() / 1000,
        credited: landing
          ? amountsOf(landing.lootcredited)
          : player
            ? amountsOf(player.lootcredited)
            : creditedOf(response, descent),
        takeover,
        ...(landing
          ? {
              inferno: {
                // A pit floor (beta 12): cleared at 90%, with its milestone; never back.
                result: {
                  ...(target.pitFloor !== undefined
                    ? pitOutcome(target.pitFloor, landing.damage, pitLandingOf(response))
                    : tribeOutcome(landing.won)),
                  damage: landing.damage,
                },
                taken: amountsOf(landing.loot) ?? none,
                backAt: landing.respawnat > 0 ? landing.respawnat : null,
                purse: amountsOf(landing.total) ?? none,
              },
            }
          : {}),
        // The server landed it without this page: its battle, not the screen's. A yard
        // whose landing has its own words below keeps those.
        ...(late && figures
          ? {
              ...(late.calledoff ? { note: CALLED_OFF } : late.saved ? {} : { note: LANDED_WITHOUT_YOU }),
              landed: figures,
              result: {
                ...(late.calledoff
                  ? { outcome: "The battle was called off.", tone: "neutral" as const }
                  : describeOutcome(target.kind, target.name, figures.damagePercent ?? 0, isPracticeCamp(target), infernoPlayer)),
                damage: figures.damagePercent ?? 0,
              },
            }
          : {}),
        // A camp attack that did not become the Repeat attack plan (patch 8.2, 8.3).
        ...(missed ? { warn: missed } : {}),
        ...(yardLanded && target.eventYard
          ? { result: { ...eventYardOutcome(target.eventYard.event, target.name, yardLanded.won, yardLanded.bonusOpen), damage: yardLanded.damage } }
          : {}),
        ...(held ? { result: held } : {}),
        // A Descent fight the server's battle overruled: its outcome, not the screen's.
        ...(overruled
          ? {
              note: SERVER_RESULT_USED,
              result: { ...describeOutcome(target.kind, target.name, overruled.damage), damage: overruled.damage },
            }
          : {}),
        // The server's damage has the last word (Flash ended a player attack with no popup).
        ...(player
          ? {
              inferno: {
                result: {
                  title: PLAYER_RESULT_TITLE,
                  ...describeOutcome("main", target.name, player.damage, false, true),
                  damage: player.damage,
                },
                taken: playerTaken(amountsOf(player.loot) ?? none, session.state().loot),
                backAt: null,
                purse: amountsOf(player.total) ?? none,
              },
            }
          : {}),
      };
    };

    const warnIfDue = (): void => {
      if (warned || session.state().phase === "ended") return;
      const elapsed = (now() - mountedAt) / 1000;
      const window = saveWindowSeconds(session.state().declareWar);
      if (elapsed < window - WINDOW_MARGIN_SECONDS) return;
      warned = true;
      const left = Math.max(0, Math.round(window - elapsed));
      notices.show(
        "attack-window",
        `The server stops accepting this attack's result in about ${left} s. ` +
          "Retreat now to keep what you have done.",
        { level: "warning" },
      );
    };
    const timer = window.setInterval(warnIfDue, 1000);

    const stopResend = (): void => {
      if (resendTimer !== null) window.clearTimeout(resendTimer);
      resendTimer = null;
    };

    /** The connection lost the save: it goes again by itself, for as long as the server may still take it. */
    const resendLater = (): void => {
      const elapsed = (now() - mountedAt) / 1000;
      if (tornDown || elapsed > saveWindowSeconds(session.state().declareWar) + RESEND_PAST_WINDOW_SECONDS) return;
      stopResend();
      const wait = RESEND_WAITS_MS[Math.min(resends, RESEND_WAITS_MS.length - 1)]!;
      resends += 1;
      resendTimer = window.setTimeout(() => void attempt(true), wait);
    };
    const onOnline = (): void => {
      if (resendTimer !== null) void attempt(true);
    };
    page.window.addEventListener("online", onOnline);

    /** Nothing to save: the server only hears that the attack is over, so the yard is free. */
    const sayLeft = (): void => {
      if (toldLeft) return;
      toldLeft = true;
      // The session's target carries the attack load; the map's own does not (`AttackScene.ts`).
      void tellLeft(session.target, token);
    };

    /** `quiet` when it goes again by itself: the panel keeps its words until there is news. */
    const attempt = async (quiet = false): Promise<void> => {
      if (saved || inFlight || !payload) return;
      inFlight = true;
      stopResend();
      if (!quiet) show({ kind: "saving" });
      try {
        const response = await save(payload);
        saved = true;
        show(savedFrom(response));
      } catch (caught) {
        // Refused because its keepalive copy landed first is not a failure.
        if (!saved) {
          showFailure(caught);
          if (caught instanceof NetworkError) resendLater();
        }
      } finally {
        inFlight = false;
      }
    };

    /**
     * What a failed save shows. A replay past the server's deadline is not a
     * failure on Map Room 2 (the finaliser lands it); a tribe attack sends its
     * save again once after a few seconds, and only a second timeout fails.
     * The resend is not cancelled if the player leaves the screen meanwhile:
     * the result still lands.
     */
    const showFailure = (caught: unknown): void => {
      if (!isReplayPending(caught)) {
        show({ kind: "failed", failure: describeSaveFailure(caught) });
        return;
      }
      if (!isTribe) {
        show({ kind: "pending", message: PENDING_MESSAGE });
        return;
      }
      if (resent) {
        show({ kind: "failed", failure: PENDING_GAVE_UP });
        return;
      }
      resent = true;
      show({ kind: "pending", message: PENDING_RESEND_MESSAGE });
      window.setTimeout(() => void attempt(), REPLAY_RESEND_DELAY_MS);
    };

    /** The save, as a request that outlives the page. Once. */
    const sendOnLeave = (): void => {
      if (saved || sentOnLeave || !payload) return;
      sentOnLeave = true;
      show({ kind: "saving" });
      saveOnLeave(payload, token).then(
        (response) => {
          saved = true;
          show(savedFrom(response));
        },
        (caught: unknown) => {
          // A duplicate of a save that already landed is refused; that is not a failure.
          if (!saved) showFailure(caught);
        },
      );
    };

    /**
     * The player is leaving the attack screen. A running attack with a drop
     * ends here and its save goes as the page goes. When the page itself is
     * going, a save already sent but not yet answered is sent again the same
     * way, because the browser cancels an ordinary request with its page; an
     * in-app exit leaves that request running.
     */
    const leave = (unloading: boolean): void => {
      const phase = session.state().phase;
      if (phase === "running" || phase === "loaded") {
        if (!session.hasActed() && !infernoPlayer) {
          sayLeft();
          // A page the browser keeps and shows again finds its attack over.
          if (unloading) session.leave();
          return;
        }
        leaving = true;
        session.leave();
        return;
      }
      if (phase === "ended" && unloading && !saved) sendOnLeave();
    };

    const onPageHide = (): void => {
      leave(true);
      offer?.declineOnLeave(true);
    };
    page.window.addEventListener("pagehide", onPageHide);

    /**
     * The guided start's practice attack (tutorial-fix, 14 Dec 2026): its
     * landing has already moved the guide on (`planPracticeLanding`), so the
     * panel leads to the next step itself. Won: Return home, where Goals
     * waits; lost: Try again, Bob's free retry, then the map with the camp
     * glowing. Bob's line sits in the panel, above the button.
     */
    const practiceCamp = isPracticeCamp(target) && !mounts.practice && !mounts.watch;
    let retrying = false;
    const retryPractice = (): void => {
      if (retrying) return;
      retrying = true;
      void (deps.practiceRetry ?? practiceRetry)().then((outcome) => {
        if (outcome === "retry") goToMap();
        else goToOutpost(MAIN_YARD);
      });
    };
    const practiceEnd = (): { won: boolean; returnLabel: string; onReturn: () => void } | null => {
      if (!practiceCamp) return null;
      const won = session.state().damagePercent >= VICTORY_THRESHOLD;
      return won
        ? { won, returnLabel: RETURN_HOME, onReturn: () => goToOutpost(MAIN_YARD) }
        : { won, returnLabel: "Try again", onReturn: retryPractice };
    };

    const openPanel = (): void => {
      if (panel || tornDown) return;
      const practice = practiceEnd();
      panel = new EndAttackPanel({
        // A helper never clears a friend's Wasteland yard: past 89% it reads as weakened (owner, 13 Dec 2026).
        summary: heldSummary(summariseAttack(session), isWastelandHelp(target), target.wasteland?.ownerName),
        ...(descent || target.eventYard || target.wasteland ? { returnLabel: RETURN_HOME } : {}),
        // A pit floor's way back is the pit's window (beta 12, `backToPit`).
        ...(target.pitFloor !== undefined ? { returnLabel: PIT_RETURN } : {}),
        // Flash's Return Home went to the Inferno yard; Return to map opens the Inferno map over it.
        ...(fromInfernoYard(target) ? { home: { label: RETURN_HOME, onHome: () => goToOutpost(INFERNO_YARD) } } : {}),
        onReturn: () => {
          offer?.declineOnLeave(false);
          returnToMap();
        },
        onRetry: () => void attempt(),
        onLeave: () => {
          // The server lands what it has of the attack now, rather than hold the yard for the rest of its window.
          sayLeft();
          returnToMap();
        },
        ...(practice && { returnLabel: practice.returnLabel, onReturn: practice.onReturn }),
      }).mount(modal);
      if (practice) {
        panel.setGuide(practiceEndBob(practice.won ? LINES.won : LINES.lostHere, practice.won ? "happy" : "worried"));
      }
      if (shown) showOn(panel, shown);
      if (offer) panel.setExtra(offer.element);
      if (eventExtra) panel.setExtra(eventExtra);
      // The result is on screen (issue #227): the server's own copy decides what it counts for.
      guideBus.emit("attackEnded", {
        baseid: target.baseid,
        destroyed: session.state().damagePercent >= VICTORY_THRESHOLD,
      });
      creditHud();
      playDescent();
      playWasteland();
    };

    /** Opens the panel once nothing on screen is still playing out, or the wait runs out. */
    const openWhenSettled = (): void => {
      if (!presentation.playing()) {
        openPanel();
        return;
      }
      const since = now();
      waiting = window.setInterval(() => {
        if (presentation.playing() && now() - since < END_PANEL_MAX_WAIT_MS) return;
        if (waiting !== null) window.clearInterval(waiting);
        waiting = null;
        openPanel();
      }, END_PANEL_POLL_MS);
    };

    const onEnded = (): void => {
      if (ended) return;
      ended = true;
      notices.clear("attack-window");
      // An attack the player never touched is not saved (#79): no drop, no
      // bomb, no siege means nothing happened to either yard. An Inferno
      // player attack is: it counts once started, and its save, with nothing
      // flung, is what keeps the army (WP 3.5).
      if (!session.hasActed() && !infernoPlayer) {
        show({ kind: "unsent" });
        sayLeft();
      } else {
        payload = buildAttackSave(session, { nameOf });
        if (leaving) sendOnLeave();
        else void attempt();
      }
      openWhenSettled();
    };

    const unsubscribe = session.subscribe((state) => {
      if (state.phase === "ended") onEnded();
    });
    if (session.state().phase === "ended") onEnded();

    if (import.meta.env.DEV) {
      (globalThis as Record<string, unknown>)["__attackEnd"] = {
        session,
        payload: () => buildAttackSave(session, { nameOf }),
      };
    }

    return () => {
      // The scene is going (in-app navigation, a sign-out): that is leaving too.
      leave(false);
      offer?.declineOnLeave(false);
      offer?.destroy();
      offer = null;
      stopDescentResult?.();
      stopFrostmaw?.();
      tornDown = true;
      page.window.removeEventListener("pagehide", onPageHide);
      page.window.removeEventListener("online", onOnline);
      stopResend();
      unsubscribe();
      window.clearInterval(timer);
      if (waiting !== null) window.clearInterval(waiting);
      waiting = null;
      panel?.close();
      panel = null;
      if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__attackEnd"];
    };
  };
};

const plugin = createEndPlugin();
ATTACK_PLUGINS.push(plugin);
