import { presence } from "@/game/presence/presencePing";
import { raidRefusal, type RaidView } from "@/api/raid";
import { isNewVersionRefusal } from "@/api/rulesStamp";
import { waveApi, type WaveApi, type WaveStatus } from "@/api/waves";
import { setRaidRun } from "@/game/raid/raidSession";
import { rememberWaveArmy } from "@/game/waves/waveText";
import { raidWatch } from "@/game/raid/raidWatch";
import { raidOnYard } from "@/game/raid/raidYardFlow";
import { onWaveStatus, requestWaveCard, setWaveFeed } from "@/game/waves/waveFeed";
import { brukkargIntroPopup } from "@/ui/eventYards/BrukkargIntro";
import { waveIntroPopup } from "@/ui/waves/WaveScreens";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";
import { screenBusy } from "./announcements";
import { boardTakesOver } from "@/ui/noticeBoard/contract";

/**
 * Own-yard plugin for the wave events (beta 10, Wild Monster Invasion), on
 * the main yard only: while a wave event is on, its status goes to the wave
 * feed (`game/waves/waveFeed.ts`) for the Events card and button (no bar on
 * the yard, owner 27 Nov 2026), and "Start wave N" calls it (`POST
 * /bm/events/wave/next`); the server answers with the wave already fought,
 * and the raid scene plays it as a raid (`RaidRun.wave`). Its result shows
 * when the yard opens again (`plugins/raid.ts`, `showWaveResult`), whose
 * "Next wave" comes back here ({@link callNextWave}).
 */

/** Compatibility retry for servers without the presence run marker. */
export const WAVE_STATUS_REFRESH_MS = 120_000;

export const WAVE_START_FAILED = "Could not start the wave. Try again.";

const SEEN_KEY = "bymr.waveIntroSeen";

/** How often a waiting arrival pop-up checks whether the screen is free, ms. */
export const INTRO_WAIT_MS = 1_000;

/** Whether this device has yet to show run `run`'s arrival pop-up. */
export const introDue = (run: string): boolean => {
  try {
    return window.localStorage.getItem(SEEN_KEY) !== run;
  } catch {
    return false;
  }
};

/** Marks run `run`'s arrival pop-up seen, once the player has closed it (a yard reload under it shows it again). */
export const markIntroSeen = (run: string): void => {
  try {
    window.localStorage.setItem(SEEN_KEY, run);
  } catch {
    /* private mode: shown again next time */
  }
};

/** The open yard's caller, for the result pop-up's "Next wave". */
let caller: (() => void) | null = null;

/** Calls the next wave from the open yard, if one is open. */
export const callNextWave = (): void => caller?.();

/**
 * Calls the next wave: the server fights it, the raid scene plays it. A
 * refusal says why in the server's words; anything else gets a general line.
 */
export const startWave = async (
  mounts: Pick<YardMounts, "store" | "scene" | "notices">,
  api: Pick<WaveApi, "next"> = waveApi,
): Promise<boolean> => {
  try {
    const response = await api.next();
    if (response.wave.next !== null) rememberWaveArmy(response.wave.run, response.wave.next, response.wave.preview);
    setRaidRun({ raid: response.raid, fight: response.fight, save: mounts.store.save, wave: response.wave });
    mounts.scene.openRaid();
    return true;
  } catch (caught) {
    // The "New version" card is up (`onNewVersionRefusal`): it says it all.
    if (isNewVersionRefusal(caught)) return false;
    const refused = raidRefusal(caught) !== null && caught instanceof Error && caught.message !== "";
    mounts.notices.show("wave", refused ? caught.message : WAVE_START_FAILED, { level: "info", timeoutMs: 6_000 });
    return false;
  }
};

/**
 * Whether the open raid keeps a wave from starting. Moloch's raid that only
 * waits on the Inferno yard does not: the server puts it aside for the wave,
 * and it opens again on the next visit there (live reports, 1 Jan 2027).
 */
export const holdsWave = (raid: RaidView | null): boolean =>
  raid !== null && (raidOnYard(raid, "main") || raid.phase === "fighting");

export const wavesYardPlugin: YardPlugin = (mounts) => {
  const { store, overlay } = mounts;
  if (store.kind !== "main") return;
  let status: WaveStatus | null = store.save.wave ?? null;
  let loaded = store.save.wave !== undefined;
  let marker: string | null = status ? `${status.run}:${status.endsAt}` : null;
  // A load with wave status comes from a server that also sends the presence marker.
  let signalled = loaded;
  let lastRead = Date.now();
  let dirty = !loaded;
  let asking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let gone = false;
  let intro: { close(): void } | null = null;
  let introTimer: ReturnType<typeof setTimeout> | undefined;

  const go = (): void => {
    if (busy || !status || status.next === null) return;
    busy = true;
    publish();
    void startWave(mounts).then((started) => {
      if (started || gone) return;
      busy = false;
      publish();
    });
  };
  // The Events card and button read this (no bar on the yard, owner 27 Nov 2026).
  const publish = (): void => setWaveFeed(status, busy, holdsWave(raidWatch.current));
  setWaveFeed(null);
  caller = go;

  const schedule = (): void => {
    clearTimeout(timer);
    if (gone || document.hidden) return;
    const remaining = status ? (status.endsAt - store.now()) * 1000 : Infinity;
    const end = remaining > 0 ? remaining : Infinity;
    const delay = dirty || !signalled ? Math.min(end, WAVE_STATUS_REFRESH_MS) : end;
    if (Number.isFinite(delay)) {
      // Browser timers cap at a signed 32-bit delay; dashboard runs can last 30 days.
      const wait = Math.min(delay, 2_147_483_647);
      timer = setTimeout(() => {
        if (wait < delay) {
          schedule();
          return;
        }
        dirty = true;
        void refresh();
      }, Math.max(0, wait));
    }
  };
  /**
   * The arrival pop-up, once per run on this device. It takes its turn with
   * the yard's other pop-ups and waits while Bob's guided start has the yard
   * (`screenBusy`): over the guided start it sat under Bob's spotlight, and a
   * new player could only press Skip (bug reports 89 and 90, 10 Dec 2026).
   */
  const showIntro = (): void => {
    clearTimeout(introTimer);
    if (gone || document.hidden || intro || !status || status.beaten !== 0 || status.lost !== 0) return;
    if (holdsWave(raidWatch.current) || !introDue(status.run)) return;
    // The Notice Board's Events tab has the intro as a NEW poster (beta 12).
    if (boardTakesOver("waveIntro")) return;
    if (screenBusy(mounts)) {
      introTimer = setTimeout(showIntro, INTRO_WAIT_MS);
      return;
    }
    const run = status.run;
    // Brukkarg War meets its boss instead (beta 12): his portrait, three lines and "View event".
    intro =
      status.event === "brukwar"
        ? brukkargIntroPopup(requestWaveCard, () => markIntroSeen(run)).mount(overlay.modal)
        : waveIntroPopup(status, go, () => markIntroSeen(run)).mount(overlay.modal);
  };
  const apply = (): void => {
    showIntro();
    publish();
    schedule();
  };
  const refresh = async (): Promise<void> => {
    if (gone || document.hidden || asking) return;
    asking = true;
    dirty = false;
    const requestedMarker = marker;
    try {
      const answer = await waveApi.status();
      if (gone) return;
      status = answer.wave;
      loaded = true;
      lastRead = Date.now();
      if (!signalled) marker = status ? `${status.run}:${status.endsAt}` : null;
    } catch {
      dirty = true;
    } finally {
      asking = false;
    }
    if (gone) return;
    apply();
    if (requestedMarker !== marker && dirty) void refresh();
  };
  const stopPresence = presence.onAnswer((answer) => {
    if (!answer || typeof answer !== "object" || !("waveRun" in answer)) return;
    const next = (answer as { waveRun: unknown }).waveRun;
    if (next !== null && typeof next !== "string") return;
    signalled = true;
    if (next !== marker) {
      marker = next;
      dirty = true;
    }
    if (dirty) void refresh();
    else schedule();
  });
  const visibility = (): void => {
    clearTimeout(timer);
    clearTimeout(introTimer);
    if (document.hidden) return;
    if (!loaded || dirty || (!signalled && Date.now() - lastRead >= WAVE_STATUS_REFRESH_MS) ||
      (status && status.endsAt <= store.now())) void refresh();
    else apply();
  };
  document.addEventListener("visibilitychange", visibility);
  if (loaded) {
    if (!document.hidden) apply();
  } else void refresh();
  // A wild raid open or fighting: the card's Start waits (the server would refuse the wave).
  const stopWatch = raidWatch.subscribe(publish);
  const stopNotes = onWaveStatus((fresh) => {
    if (!status || fresh.run !== status.run) return;
    status = fresh;
    publish();
  });

  return () => {
    gone = true;
    if (caller === go) caller = null;
    clearTimeout(timer);
    clearTimeout(introTimer);
    stopPresence();
    document.removeEventListener("visibilitychange", visibility);
    stopWatch();
    stopNotes();
    setWaveFeed(null);
  };
};

YARD_PLUGINS.push(wavesYardPlugin);
