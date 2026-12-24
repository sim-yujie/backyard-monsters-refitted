import { raidApi, type RaidApi } from "@/api/raid";
import { classicLook } from "@/game/classicLook";
import type { AttackPlugin } from "@/game/attack/attackPlugins";
import { battlePlugin } from "@/game/attack/plugins/battle";
import { raidSheetQueue } from "@/game/attack/sheetQueue";
import { MOLOCH_RAID_GONE } from "@/game/inferno/emergenceText";
import { isMolochRaid } from "@/game/inferno/molochRaid";
import { CHRISTMAS_GIFT_TYPE, GIFT_BANNER, GIFT_BANNER_MS } from "@/game/gift/christmasGift";
import { followGiant } from "@/game/gift/followGiant";
import { warmGiantPokey } from "@/game/gift/giantPokey";
import { TROJAN_HORSE_TYPE } from "@/game/trojan/trojanHorse";
import { TRAP_BANNER, TRAP_BANNER_MS } from "@/game/trojan/trojanText";
import { waveStripLine } from "@/game/waves/waveText";
import { surrenderWave, waveName, type WaveSurrenderResponse } from "@/api/waves";
import { confirmSurrender } from "@/ui/waves/WaveScreens";
import { scriptMonsters, WaveFightHud, yardHealth } from "@/ui/waves/WaveFight";
import { gameIcon } from "@/ui/gameIcon";
import { prefersReducedMotion } from "@/ui/reducedMotion";
import "@/ui/styles/raid.css";
import { finishRaidFight, type RaidFinish } from "./raidFinish";
import { raidEvents, setRaidNote, setRaidResult } from "./raidSession";
import { DONT_PANIC } from "./raidText";
import { raidWatch } from "./raidWatch";
import { playTrapEnding, type TrapEnding } from "./trapEnding";

/**
 * The raid scene's own package (issue #226 WP4, `docs/design/wild-raids.md`
 * §4.3): plays the fight the server already fought on the player's own yard,
 * with "Don't Panic!" in the strip, and when it is over lands it
 * (`/raid/finish`) and opens the yard, which shows the result.
 *
 * The scene mounts only {@link RAID_PLUGINS}: the battle layer, which draws
 * the fight, and this. No drop, no army and no save of an attack.
 *
 * At 2x the fight can end here before the server takes a finish; the finish
 * then waits (`tooEarly`), with "Don't Panic!" swapped for a waiting line.
 *
 * A Trojan Horse's fight is a `RaidRun` too (`trojan: true`, issue #327,
 * `docs/design/trojan-horse.md` §5), reusing every bit of this: only the
 * trap banner ahead of "Don't Panic!" (§3.4) and the belly door opening on
 * each spawn (§3.5) are its own. So is the Christmas present's (`gift: true`,
 * beta 13), with its own banner and the present torn open. Both end with a
 * short scene of the horse or the box falling apart (`trapEnding.ts`).
 */

export interface RaidPluginDeps {
  readonly api: Pick<RaidApi, "finish">;
  /** A wave event's surrender (`POST /bm/events/wave/surrender`). */
  readonly surrender?: (id: string, tick: number) => Promise<WaveSurrenderResponse>;
  /** Asks before a surrender; resolves true to surrender. */
  readonly confirmSurrender?: (host: HTMLElement, wave: string) => Promise<boolean>;
  /** Server unix seconds now. */
  readonly serverNow: () => number;
  /** Forgets the raid once it has landed or gone. */
  readonly clearRaid: () => void;
  readonly wait: (ms: number) => Promise<void>;
  /**
   * Called as the fight is over and its finish goes out: forgets the sheet
   * downloads not yet started and starts no new one until the returned
   * release is called (`sheetQueue.ts`), so the finish never waits behind
   * paintings for a connection. None when left out.
   */
  readonly holdSheets?: () => () => void;
}

/**
 * The horse's belly door: open frame, then real time (not game ticks, so it
 * reads the same at 1x and 2x) before it swings shut again (design §3.5,
 * `BUILDING27.as:69-77`). The art is a 2-frame strip (`buildingArtData.ts`'s
 * type 27 entry): 0 closed, 1 open.
 */
export const DOOR_OPEN_MS = 450;
const DOOR_CLOSED_FRAME = 0;
const DOOR_OPEN_FRAME = 1;
const DOOR_LAYER = 0;

/**
 * What the yard says when the fight did not land. Moloch's raid called off
 * does not come back: its stage counted when the cave grew.
 */
/**
 * How long "The raid is over…" may wait on the server's answer before the
 * screen offers the way back itself (reports 44, 45: a phone left on it with
 * no button at all). A raid has no Map, Yard or Retreat while it plays.
 */
export const LEAVE_OFFER_MS = 8_000;
/** The notice that offers it, and its words: one short line and the button (owner, 15 Nov). */
export const LEAVE_NOTICE = "raid-leave";
export const LEAVE_TEXT = "Raid over";
export const LEAVE_LABEL = "Back to yard";

/**
 * The longest the raid screen waits, once the fight is over and landed, for
 * what it still plays out (`AttackPresentation.playing`): above all the
 * raiders still standing walking off (`walkOff.ts`), as they do when the raid
 * timer ends a raid (owner's pick A, 20 Dec 2026) or its cap did.
 */
export const LEAVE_PLAYOUT_MAX_MS = 4_000;
/** How often that wait looks again. */
const LEAVE_PLAYOUT_STEP_MS = 100;

export const finishNotice = (finish: RaidFinish, tribe = ""): string | null => {
  if (finish.kind === "cancelled") {
    return isMolochRaid({ tribe }) ? MOLOCH_RAID_GONE : "The raid was called off: the wild monsters will be back.";
  }
  if (finish.kind === "failed")
    return "Could not reach the server to land the raid. Your yard shows what the server has.";
  return null;
};

export const createRaidPlugin =
  (deps: RaidPluginDeps): AttackPlugin =>
  (mounts) => {
    const run = mounts.raid;
    if (!run) return;
    const { session } = mounts;

    const waves = raidEvents(run);
    const banner = document.createElement("span");
    banner.className = "raid-panic";
    banner.setAttribute("role", "status");
    mounts.hudSlot.append(banner);

    // Sprung from the Trojan Horse: the trap banner shows first, the usual
    // raid look (HUD hidden, "Don't Panic!") only once it has had its few
    // seconds (design §3.4, §5). A wild raid's warning already told the
    // player what is coming, so it starts playing at once, as before.
    let started = false;
    // A wave event's wave: its name in the strip for the whole fight
    // ("Wave 7 of 32"), as Flash's warning line named it (`wmi_warning`).
    const waveLine = run.wave && run.wave.next !== null ? waveStripLine(run.wave.next, run.wave.firstBonusWave) : null;
    // The wave's own pieces (neon's direction A): the "WAVE 7" slam, then the
    // status pill with the yard's health and the monsters left. The strip's
    // own "Don't Panic" line stays hidden until the wave is over.
    const fightHud =
      run.wave && run.wave.next !== null && waveLine
        ? new WaveFightHud({
            layer: mounts.hudLayer ?? (mounts.hudSlot.closest(".attack-strip")?.parentElement as HTMLElement | null) ?? mounts.modal,
            strip: mounts.hudSlot.closest<HTMLElement>(".attack-strip"),
            wave: run.wave,
            label: waveLine.replace("Bonus wave", "Bonus"),
            shortLabel:
              run.wave.next >= run.wave.firstBonusWave ? `B${run.wave.next - run.wave.firstBonusWave + 1}` : `W${run.wave.next}`,
            slam: waveName(run.wave.next, run.wave.firstBonusWave).toUpperCase(),
          })
        : null;
    const monstersInAll = fightHud ? scriptMonsters(waves) : 0;
    if (waveLine) {
      banner.classList.add("raid-panic--wave");
      banner.hidden = true;
      mounts.hudSlot.closest(".attack-strip")?.classList.add("attack-strip--wave");
    }
    const lookAt = (x: number, y: number): void => {
      if (!mounts.camera) return;
      mounts.camera.centreOn(mounts.renderer.yardToWorld(x, y));
      mounts.camera.dirty = true;
    };
    const startFight = (): void => {
      started = true;
      banner.textContent = waveLine ?? DONT_PANIC;
      fightHud?.slam();
      session.playScript(waves, run.fight.tick);
      if (run.trojan || run.gift) session.hold(false);
      // The view turns to meet the first wave, as the Baiter's does: halfway
      // between it and the yard.
      const first = waves[0];
      if (first && !run.gift) lookAt(first.x / 2, first.y / 2);
    };

    let trapTimer: ReturnType<typeof setTimeout> | null = null;
    let stopFollowing: (() => void) | null = null;
    if (run.trojan) {
      banner.textContent = TRAP_BANNER;
      // The horse's first monster lands in the fight's first tenth of a second: the clock waits for the banner.
      session.hold(true);
      trapTimer = setTimeout(startFight, TRAP_BANNER_MS);
    } else if (run.gift) {
      // The Christmas present (beta 13): torn open under its own banner, the
      // view on it, then on the giant all the way to the yard.
      banner.textContent = GIFT_BANNER;
      warmGiantPokey(classicLook());
      // The giant lands a second into the fight: the clock waits for the banner.
      session.hold(true);
      const present = Object.values(run.fight.yard.buildingdata).find((building) => building.t === CHRISTMAS_GIFT_TYPE);
      if (present?.id !== undefined) mounts.renderer.setBuildingDamage(present.id, 0);
      const landing = waves[0];
      if (landing && mounts.camera) {
        const from = mounts.renderer.yardToWorld(landing.x, landing.y);
        lookAt(landing.x, landing.y);
        stopFollowing = followGiant(
          {
            at: () => {
              const giant = session.battle()?.creeps().find((creep) => creep.giantSize !== undefined && creep.hp > 0);
              return giant ? mounts.renderer.yardToWorld(giant.ix, giant.iy) : null;
            },
            centreOn: (point) => {
              mounts.camera.centreOn(point);
              mounts.camera.dirty = true;
            },
            canvas: mounts.canvas,
          },
          from,
        );
      }
      trapTimer = setTimeout(startFight, GIFT_BANNER_MS);
    } else {
      startFight();
    }

    // The belly door, one open-close per spawn (§3.5): found once by id
    // since `run.fight.yard.buildingdata` is the fight's own frozen yard, not
    // the live one `findTrojanHorse` reads. Absent on anything but a sprung
    // Trojan Horse's own fight.
    const horseId = run.trojan
      ? Object.values(run.fight.yard.buildingdata).find((building) => building.t === TROJAN_HORSE_TYPE)?.id
      : undefined;
    const doorTimers = new Set<ReturnType<typeof setTimeout>>();
    let spawned = 0;
    const checkSpawns = (tick: number): void => {
      if (!started || horseId === undefined) return;
      while (spawned < waves.length && waves[spawned]!.t <= tick) {
        spawned += 1;
        mounts.renderer.setAnimFrame(horseId, DOOR_LAYER, DOOR_OPEN_FRAME);
        const timer = setTimeout(() => {
          doorTimers.delete(timer);
          mounts.renderer.setAnimFrame(horseId, DOOR_LAYER, DOOR_CLOSED_FRAME);
        }, DOOR_OPEN_MS);
        doorTimers.add(timer);
      }
    };

    let finishing = false;
    let gone = false;
    /** The player went back to the yard; the finish may still be on its way. */
    let left = false;
    /** The server said `tooEarly` and its wait is running: no way back offered meanwhile. */
    let early = false;
    /** Lets the sheet downloads go again (`holdSheets`): when the finish is back, or this screen is gone. */
    let release: (() => void) | null = null;
    /** Offers "Back to yard" while the finish is slow; shown again if dismissed. */
    let offerTimer: ReturnType<typeof setInterval> | null = null;
    const stopOffer = (): void => {
      if (offerTimer !== null) clearInterval(offerTimer);
      offerTimer = null;
      mounts.notices.clear(LEAVE_NOTICE);
    };
    /** The horse or the present falling apart, once the fight is over (`trapEnding.ts`). */
    let ending: TrapEnding | null = null;
    const playEnding = (): void => {
      const type = run.trojan ? TROJAN_HORSE_TYPE : run.gift ? CHRISTMAS_GIFT_TYPE : null;
      const id = Object.values(run.fight.yard.buildingdata).find((building) => building.t === type)?.id;
      if (type === null || id === undefined || !mounts.camera) return;
      const { camera, renderer, presentation } = mounts;
      ending = playTrapEnding({
        id,
        yard: renderer,
        layer: mounts.battleLayer,
        viewAt: () => {
          const view = camera.visibleWorldRect();
          return { x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 };
        },
        centreOn: (point) => {
          camera.centreOn(point);
          camera.dirty = true;
        },
        crumble: (building) => presentation.crumble(building),
        playing: () => presentation.playing(),
        onStart: () => stopFollowing?.(),
        still: prefersReducedMotion() || session.skipped,
      });
    };
    const leave = (): void => {
      if (gone || left) return;
      left = true;
      stopOffer();
      // A trap's closing scene has waited for the walk-off itself; the player's own way back cuts it short.
      if (ending) {
        ending.stop();
        mounts.goToYard?.();
        return;
      }
      // The raiders left walk off first, rather than vanishing as the yard opens.
      const since = Date.now();
      const go = (): void => {
        if (gone) return;
        if (mounts.presentation?.playing() && Date.now() - since < LEAVE_PLAYOUT_MAX_MS) {
          setTimeout(go, LEAVE_PLAYOUT_STEP_MS);
          return;
        }
        mounts.goToYard?.();
      };
      go();
    };
    /**
     * The way back, {@link LEAVE_OFFER_MS} after the finish (or its next try)
     * went out. Never during a `tooEarly` wait: a yard load before the server
     * would take the finish calls the fight off (owner Q1); from then on the
     * yard load lands it itself (patch 7.5, `settleRaidOnYardLoad`).
     */
    const startOffer = (): void => {
      if (offerTimer !== null) clearInterval(offerTimer);
      offerTimer = setInterval(() => {
        if (!gone && !left && !early) {
          mounts.notices.show(LEAVE_NOTICE, LEAVE_TEXT, { level: "info", actionLabel: LEAVE_LABEL, onAction: leave });
        }
      }, LEAVE_OFFER_MS);
    };
    const finish = async (): Promise<void> => {
      if (finishing) return;
      finishing = true;
      banner.hidden = false;
      banner.textContent = waveLine ? "The wave is over…" : "The raid is over…";
      // Only once the fight is over: a raid may not be left while it plays.
      startOffer();
      release = deps.holdSheets?.() ?? null;
      try {
        const landing = finishRaidFight({
          api: deps.api,
          id: run.raid.id,
          serverNow: deps.serverNow,
          wait: deps.wait,
          onEarlyWait: (waiting) => {
            early = waiting;
            if (gone || left) return;
            if (waiting) {
              stopOffer();
            } else {
              startOffer();
            }
          },
        }).finally(() => release?.());
        // The request is on its way: a trap's closing scene plays meanwhile and never holds it up.
        try {
          playEnding();
        } catch (caught) {
          console.warn("The closing scene could not play", caught);
        }
        const outcome = await landing;
        // The watch first, so a yard the result opens afresh does not find the
        // fight still going (its lock). The result is kept for the yard even
        // when this screen has gone meanwhile; an open yard is told, and shows
        // it once (`plugins/raid.ts`).
        try {
          deps.clearRaid();
        } finally {
          if (outcome.kind === "landed") setRaidResult(outcome.result);
        }
        const notice = finishNotice(outcome, run.raid.tribe);
        // Dropped if the yard's load landed this raid meanwhile (patch 7.5).
        if (notice) setRaidNote(notice, run.raid.id);
      } finally {
        // The scene always ends by itself (`trapEnding.ts`), or at a tap.
        await ending?.done;
        // Whatever went wrong above, the player is never left on this screen.
        leave();
      }
    };

    // A wave event's wave can be given up (Flash's Surrender, owner's pick A):
    // asked first, then the server lands only the damage done so far.
    let surrenderButton: HTMLButtonElement | null = null;
    const surrender = deps.surrender;
    if (run.wave && run.wave.next !== null && surrender) {
      const name = waveName(run.wave.next, run.wave.firstBonusWave);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn--danger wave-surrender-button";
      button.setAttribute("aria-label", "Surrender");
      button.title = "Surrender";
      // The painted flag; the word goes on a phone, where the strip has one row.
      button.append(gameIcon("retreat", { size: 24, decorative: true, className: "wave-surrender-button__icon" }));
      const word = document.createElement("span");
      word.className = "wave-surrender-button__word";
      word.textContent = "Surrender";
      button.append(word);
      button.addEventListener("click", () => {
        if (finishing || gone) return;
        button.disabled = true;
        void (deps.confirmSurrender ?? confirmSurrender)(mounts.modal, name).then(async (yes) => {
          if (!yes || finishing || gone) {
            button.disabled = false;
            return;
          }
          finishing = true;
          banner.hidden = false;
          banner.textContent = "Surrendered…";
          try {
            const answer = await surrender(run.raid.id, session.state().tick);
            try {
              deps.clearRaid();
            } finally {
              setRaidResult(answer.result);
            }
          } catch {
            mounts.notices.show("wave", "The surrender did not go through. Try again.", { level: "info", timeoutMs: 6_000 });
            banner.textContent = waveLine ?? DONT_PANIC;
            banner.hidden = Boolean(waveLine);
            finishing = false;
            button.disabled = false;
            // The fight ended meanwhile: land it the usual way.
            if (session.state().phase === "ended") void finish();
            return;
          }
          leave();
        });
      });
      // Top right, under the strip, apart from the speed buttons (neon's direction A).
      if (fightHud) fightHud.adopt(button);
      else mounts.hudSlot.append(button);
      surrenderButton = button;
    }

    const showWave = (state: ReturnType<typeof session.state>): void => {
      if (!fightHud) return;
      // Still to come plus still on the field.
      const left = started ? Math.max(0, monstersInAll - state.creepsFlung) + state.creepsAlive : monstersInAll;
      fightHud.update(yardHealth(mounts.presentation.damageShown(state)), left);
    };
    showWave(session.state());
    const unsubscribe = session.subscribe((state) => {
      checkSpawns(state.tick);
      showWave(state);
      if (state.phase === "ended") {
        if (surrenderButton) surrenderButton.hidden = true;
        void finish();
      }
    });
    checkSpawns(session.state().tick);
    if (session.state().phase === "ended") void finish();

    return () => {
      stopOffer();
      gone = true;
      ending?.stop();
      release?.();
      if (trapTimer !== null) clearTimeout(trapTimer);
      for (const timer of doorTimers) clearTimeout(timer);
      unsubscribe();
      stopFollowing?.();
      banner.remove();
      surrenderButton?.remove();
      fightHud?.remove();
    };
  };

export const raidPlugin: AttackPlugin = createRaidPlugin({
  api: raidApi,
  surrender: surrenderWave,
  serverNow: () => raidWatch.serverNow(),
  clearRaid: () => raidWatch.set(null),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  holdSheets: () => {
    raidSheetQueue.dropWaiting();
    return raidSheetQueue.hold();
  },
});

/** What the raid scene mounts, and nothing else. */
export const RAID_PLUGINS: readonly AttackPlugin[] = [battlePlugin, raidPlugin];
