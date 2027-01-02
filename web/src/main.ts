import "./polyfills";
import "@/ui/styles/tokens.css";
import "@/ui/styles/ui.css";
import "@/ui/styles/maproom.css";
import "@/ui/styles/maproom1.css";
import "@/ui/styles/planner.css";
import "@/ui/styles/building-panel.css";
import "@/ui/styles/attack.css";
import "@/ui/styles/monsters.css";
import "@/ui/styles/hatch.css";
import "@/ui/styles/monster-window.css";
import "@/ui/styles/hcc-levels.css";
import "@/ui/styles/harvest.css";
import "@/ui/styles/repair.css";
import "@/ui/styles/recycle.css";
import "@/ui/styles/takeover.css";
import "@/ui/styles/moveyards.css";
import "@/ui/styles/skin.css";
import "@/ui/styles/kit.css";
import "@/ui/styles/kit-dialogs.css";
import "@/ui/styles/kit-popups.css";
import "@/ui/styles/kit-doors.css";
import "@/ui/styles/kit-toasts.css";
import "@/ui/styles/kit-yardmap.css";
import "@/ui/styles/kit-leftovers.css";
import "@/ui/styles/planner-blueprints.css";
import "@/ui/styles/planner-bars.css";

import { App } from "@/app/App";
import { keepDiscordReturn } from "@/app/discordReturn";
import { preloadGameScenes } from "@/app/gameLoader";
import { installChunkErrorReload } from "@/app/chunkReload";
import { installSideInsets } from "@/ui/sideInsets";
import { installErrorLog } from "@/game/bugReport/errorLog";
import { installErrorReporter, reportCaughtErrorNowWithDetail, reportCaughtInfo } from "@/game/bugReport/errorReporter";
import { GraphicsOffError } from "@/app/graphicsOff";
import { showGraphicsOffNotice } from "@/ui/GraphicsOffNotice";
import { showStartFailedNotice } from "@/ui/StartFailedNotice";
import { readStartFailureFacts, startFailureDetail, startFailureHint, startFailureMessage, startFailureReason } from "@/app/startFailure";
import { UpdateCheck, bundleNameIn, fetchLivePage, runningBundleName } from "@/app/updateCheck";
import { UpdatePrompt } from "@/ui/UpdatePrompt";
import { setReloadHost } from "@/app/settingsReload";
import { loadSettingsPlace } from "@/app/settingsReopen";
import { onNewVersionRefusal } from "@/api/rulesStamp";
import { requestsHeld } from "@/api/http";
import { applySkin } from "@/ui/skin";
import { applyFontChoice } from "@/ui/fontChoice";
import { applyHudSize } from "@/ui/hudSize";
import { installGameUiSounds } from "@/game/sound/sound";
import { takeQualityParam } from "@/game/qualityParam";
import { bootSafeMode } from "@/game/safeMode";
import { installPointerSignal } from "@/api/pointerSignal";

// Back from Discord's approval page: the one-use code comes off the address before anything can note it.
keepDiscordReturn();

// The bug report's list of recent errors, from the very start, and the
// owner's dashboard's copy of uncaught errors (the Privacy Policy says so).
installErrorLog();
installErrorReporter();
installSideInsets();

// The game past the sign-in screen is a script piece of its own (beta 9 speed
// work): its download starts now, beside the boot screen's last pieces, so the
// sign-in screen no longer waits for it and it is in hand by the time the
// player has signed in or a stored session has been checked (`gameLoader.ts`).
preloadGameScenes();

// Quality, before anything asks for it (patch 7.11): `?quality=low` in the
// address is the player's way out of a game that closes on their phone; then
// safe mode starts a level lower when the last two loads died (`safeMode.ts`).
takeQualityParam();
bootSafeMode();

// Painted windows: steel in Modern, Flash parchment in Classic (`?skin=` to test).
applySkin();
// The player's Font choice (Account Settings): the game font, Clear or Extra readable.
applyFontChoice();
applyHudSize();
// Flash's click on every button and tab, and its close on close buttons.
installGameUiSounds();
// Whether the mouse moved before each press, riding on the next requests (`api/pointerSignal.ts`).
installPointerSignal();

const host = document.querySelector<HTMLElement>("#game-root");

if (!host) {
  throw new Error("Missing #game-root in index.html");
}

const app = new App(host);

void app.start().catch((error: unknown) => {
  console.error("Failed to start:", error);
  if (error instanceof GraphicsOffError) {
    // The browser has graphics switched off: say how to turn them on, in
    // plain HTML, and still send it once as the evidence: as info, not an error (owner, 17 Dec 2026).
    reportCaughtInfo(error);
    showGraphicsOffNotice(host);
    return;
  }
  // Sent at once with the browser's graphics facts (patch 12.1, bug report
  // 112: a start that failed in Brave left no row), then whatever was half
  // drawn goes; the game's window says so, what to try and the error's words,
  // with a Reload (batch 9).
  const facts = readStartFailureFacts();
  reportCaughtErrorNowWithDetail(startFailureMessage(error), startFailureDetail(error, facts));
  host.textContent = "";
  showStartFailedNotice(host, { hint: startFailureHint(error, facts), reason: startFailureReason(error) });
});

// "New version": a tab left open across a release learns the live page now
// runs another build. A dev build serves /src/main.ts and has nothing to compare.
// The server says so too, refusing an attack start from a page whose battle
// rules are older than its own (`api/rulesStamp.ts`): the same card then.
const updatePrompt = new UpdatePrompt(host);
// "Applying…" before Settings reloads the page for a Style, Music or Monster detail change (`app/settingsReload.ts`).
setReloadHost(host);
// Settings open when that reload fired opens again in the own yard; the note is taken now, so a later refresh never finds it.
loadSettingsPlace();
onNewVersionRefusal(() => updatePrompt.show("attack"));
const running = runningBundleName();
// A tab older than the live release that asks for a piece the release no
// longer has reloads once, onto the new release (`chunkReload.ts`).
installChunkErrorReload({
  running,
  liveBundle: async () => bundleNameIn(await fetchLivePage()),
});
if (running) {
  // Not while the away screen holds every request (patch 9.4): its Reconnect reloads onto the live page anyway.
  const fetchPage = (): Promise<string> =>
    requestsHeld() ? Promise.reject(new Error("requests held: away screen")) : fetchLivePage();
  new UpdateCheck({ running, fetchPage, onNewVersion: () => updatePrompt.show() }).start();
}

// A handle for measuring in the browser: frame cost, renderer state, forced
// redraws. Development only, so nothing ships with a global back door.
if (import.meta.env.DEV) {
  (globalThis as Record<string, unknown>)["bymr"] = app;
}

// The layout check's way to the Repeat attack's result (web/e2e/layout): a
// dev build, or the check's own build (VITE_LAYOUT_CHECK=1); never a release.
if (import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1") {
  void import("@/ui/attack/autoAttackResultPreview").then(({ previewAutoAttackResult }) => {
    (globalThis as Record<string, unknown>)["__autoAttackResult"] = (kind?: "won" | "lost") => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewAutoAttackResult(modal, kind) : null;
    };
  });
  // Repeat attack's sheet in each of its states (look A, owner 20 Nov 2026).
  void import("@/ui/attack/autoAttackConfirmPreview").then(({ previewAutoAttackConfirm }) => {
    (globalThis as Record<string, unknown>)["__autoAttackConfirm"] = (state?: Parameters<typeof previewAutoAttackConfirm>[1]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewAutoAttackConfirm(modal, state) : null;
    };
  });
  // Monster Dominion over its private practice: the event yard, its map, a new outpost.
  void import("@/ui/dominion/dominionPreview").then(({ previewDominion }) => {
    (globalThis as Record<string, unknown>)["__dominionPreview"] = previewDominion;
  });
  // The alliance Members tab as its Leader, with the Helped today and Outposts columns (9 Dec 2026).
  void import("@/ui/alliance/allianceMembersPreview").then(({ previewAllianceMembers }) => {
    (globalThis as Record<string, unknown>)["__allianceMembers"] = () => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewAllianceMembers(modal) : null;
    };
  });
  // Smart moving's sheet and the Attack window's "can't gather" note (beta 9).
  void import("@/ui/attack/smartMovePreview").then(({ previewSmartMove }) => {
    (globalThis as Record<string, unknown>)["__smartMove"] = (state?: Parameters<typeof previewSmartMove>[1]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewSmartMove(modal, state) : null;
    };
  });
  // The Baiter window's friend tabs and a friend's test army (beta 9 #4), at their busiest.
  void import("@/ui/yard/baiterFriendsPreview").then(({ previewBaiterWindow, previewFriendTest }) => {
    const modal = () => document.querySelector<HTMLElement>(".overlay__layer--modal");
    (globalThis as Record<string, unknown>)["__baiterWindow"] = (view?: Parameters<typeof previewBaiterWindow>[1]) => {
      const layer = modal();
      return layer ? previewBaiterWindow(layer, view) : null;
    };
    (globalThis as Record<string, unknown>)["__baiterFriendTest"] = () => {
      const layer = modal();
      return layer ? previewFriendTest(layer) : null;
    };
  });
  // The world map's move tray (beta 9 #7), Bring to or Move from, with a fixed busy empire.
  void import("@/ui/maproom/transferPreview").then(({ previewTransferMode }) => {
    (globalThis as Record<string, unknown>)["__transferPreview"] = (state?: "in" | "out") => {
      const layer = document.querySelector<HTMLElement>(".overlay__layer:not(.overlay__layer--modal)");
      return layer ? previewTransferMode(layer, state) : null;
    };
  });
  // The wild monster alert at its busiest (beta 10): Threat 14, 4 sides, a champion.
  // Frostmaw's frost raid (beta 10): `__raidAlert(0, 0, "mystery" | "open")` and `__frostReveal()`;
  // Moloch's raid on the Inferno yard (beta 11): `__raidAlert(0, 0, "inferno")`.
  // Frostmaw's step-5 result with its trophy banner (the Christmas chain): `__frostPrize()`.
  void import("@/ui/raid/raidAlertPreview").then(({ previewFrostPrize, previewFrostReveal, previewRaidAlert }) => {
    (globalThis as Record<string, unknown>)["__frostPrize"] = (type?: number) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewFrostPrize(modal, type) : null;
    };
    (globalThis as Record<string, unknown>)["__raidAlert"] = (
      champion?: number,
      level?: number,
      frost?: "mystery" | "open" | "inferno" | "pit",
    ) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewRaidAlert(modal, champion, level, frost) : null;
    };
    (globalThis as Record<string, unknown>)["__frostReveal"] = () => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewFrostReveal(modal) : null;
    };
  });
  // The Cinder Pit's window at its busiest (beta 12): four floors cleared, the
  // fifth next with its milestone, `__pitWindow()`; `__raidAlert(0, 0, "pit")` is the pit raid.
  void import("@/ui/inferno/pitPreview").then(({ previewPitWindow }) => {
    (globalThis as Record<string, unknown>)["__pitWindow"] = (cleared?: number) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewPitWindow(modal, cleared) : null;
    };
  });
  // Frostmaw's word after a Frozen Wasteland battle in Moloch's popup (owner, 12 Dec 2026):
  // `__frostmawDialogue(moment?, look?)`, his longest line by default.
  void import("@/ui/frostmaw/frostmawDialoguePreview").then(({ previewFrostmawDialogue }) => {
    (globalThis as Record<string, unknown>)["__frostmawDialogue"] = (
      moment?: Parameters<typeof previewFrostmawDialogue>[1],
      look?: "modern" | "classic",
    ) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewFrostmawDialogue(modal, moment, look) : null;
    };
  });
  // "Call the repairman!" at its busiest count (owner, 9 Dec 2026): `__damageWindow(count?)`.
  void import("@/ui/yard/damageWindowPreview").then(({ previewDamageWindow }) => {
    (globalThis as Record<string, unknown>)["__damageWindow"] = (count?: number) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewDamageWindow(modal, count) : null;
    };
  });
  // The golden mushroom's pop-up in a season's dress, the longest title on a
  // narrow pop-up (owner, 10 Dec 2026): `__goldenMushroom("halloween")`.
  void import("@/ui/yard/MushroomReward").then(({ showGoldenMushroom }) => {
    (globalThis as Record<string, unknown>)["__goldenMushroom"] = (season?: Parameters<typeof showGoldenMushroom>[2]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      if (!modal) return null;
      const popup = showGoldenMushroom(modal, 25, season);
      return () => popup.close();
    };
  });
  // The pop-ups that open on their own, at their busiest (window roll-out
  // batch 8): `__levelUp()`, `__whatsNew()`, `__announcement()`,
  // `__weekendPopup()`, `__workersBusy()`, `__starterKits()`; and the login
  // tip (beta 13): `__loginTip()`, `__loginUpgrade()`; the Christmas
  // present's letter (beta 13): `__giftLetter()`, and a trap's closing
  // letter: `__trapLetter(held?, horse?)`.
  void import("@/ui/popupPreviews").then((previews) => {
    const hooks: Record<string, (modal: HTMLElement, ...asked: boolean[]) => (() => void) | null> = {
      __trapLetter: (modal, held, horse) => previews.previewTrapLetter(modal, held, horse),
      __levelUp: (modal) => previews.previewLevelUp(modal),
      __whatsNew: (modal) => previews.previewWhatsNew(modal),
      __claimAllAsk: (modal) => previews.previewClaimAllAsk(modal),
      __giftLetter: (modal) => previews.previewGiftLetter(modal),
      __announcement: (modal) => previews.previewAnnouncement(modal),
      __weekendPopup: (modal) => previews.previewWeekend(modal),
      __workersBusy: (modal) => previews.previewWorkersBusy(modal),
      __starterKits: (modal) => previews.previewStarterKits(modal),
      __loginTip: (modal) => previews.previewLoginTip(modal),
      __loginUpgrade: (modal) => previews.previewLoginTip(modal, true),
      __goalsDiscord: (modal) => previews.previewGoalsDiscord(modal),
      __discordLink: (modal) => previews.previewDiscordLink(modal),
      __discordMenu: () => previews.previewDiscordMenu(),
      __discordRefused: (modal) => previews.previewDiscordLink(modal, "refused"),
      __discordCodeOffer: (modal) => previews.previewDiscordLink(modal, "codeOffer"),
      __discordCode: (modal) => previews.previewDiscordLink(modal, "code"),
      __radioTower: (modal) => previews.previewRadioTower(modal),
      __radioPaused: (modal) => previews.previewRadioTower(modal, "paused"),
      __radioOff: (modal) => previews.previewRadioTower(modal, "off"),
      __radioOffer: (modal) => previews.previewRadioTower(modal, "offer"),
      __radioCodeOffer: (modal) => previews.previewRadioTower(modal, "codeOffer"),
      __radioCode: (modal) => previews.previewRadioTower(modal, "code"),
    };
    for (const [name, open] of Object.entries(hooks)) {
      (globalThis as Record<string, unknown>)[name] = (...asked: boolean[]) => {
        const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
        return modal ? open(modal, ...asked) : null;
      };
    }
  });
  // Fame's windows at their busiest (beta 13).
  void import("@/ui/fame/famePreviews").then((previews) => {
    const hooks: Record<string, (modal: HTMLElement) => () => void> = {
      __giveFame: (modal) => previews.previewGiveFame(modal),
      __giveFameSure: (modal) => previews.previewGiveFame(modal, "sure"),
      __fameProfile: (modal) => previews.previewFameProfile(modal),
      __fameBoard: (modal) => previews.previewFameBoard(modal),
    };
    for (const [name, open] of Object.entries(hooks)) {
      (globalThis as Record<string, unknown>)[name] = () => {
        const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
        return modal ? open(modal) : null;
      };
    }
  });
  // A battle event clear's pick pop-up at its busiest (beta 10): `__clearPick("pick" | "crystal")`.
  void import("@/ui/events/clearPrizePreview").then(({ previewClearPick }) => {
    (globalThis as Record<string, unknown>)["__clearPick"] = (state?: "pick" | "crystal") => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewClearPick(modal, state) : null;
    };
  });
  // "Graphics stopped" (patch 9.3) as it shows when the graphics are lost; Reload does nothing here.
  void import("@/ui/GraphicsStoppedNotice").then(({ previewGraphicsStopped }) => {
    (globalThis as Record<string, unknown>)["__graphicsStopped"] = () => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewGraphicsStopped(modal) : null;
    };
  });
  // The "Your outpost" card at its busiest (bug 73: it ran off a short screen).
  void import("@/ui/maproom/yardCardPreview").then(({ previewYardCard }) => {
    (globalThis as Record<string, unknown>)["__yardCardPreview"] = (kind?: Parameters<typeof previewYardCard>[1]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewYardCard(modal, kind) : null;
    };
  });
  // Brukkarg War's leaderboard at its busiest (beta 12): `__brukwarBoardPreview()`.
  void import("@/ui/eventYards/brukwarBoardPreview").then(({ previewBrukwarBoard }) => {
    (globalThis as Record<string, unknown>)["__brukwarBoardPreview"] = () => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewBrukwarBoard(modal) : null;
    };
  });
  // Brukkarg War's arrival (beta 12): `__brukwarIntroPreview()`; `__brukwarIntroClose()` shuts it.
  void Promise.all([import("@/ui/eventYards/BrukkargIntro"), import("@/game/waves/waveFeed")]).then(([{ brukkargIntroPopup }, { requestWaveCard }]) => {
    (globalThis as Record<string, unknown>)["__brukwarIntroPreview"] = () => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      if (!modal) return null;
      const popup = brukkargIntroPopup(requestWaveCard, () => undefined).mount(modal);
      const close = () => popup.close();
      (globalThis as Record<string, unknown>)["__brukwarIntroClose"] = close;
      return close;
    };
  });
  // A wave that opened a Brukkarg yard (13 Dec): `__brukwarYardOpenPreview(10)`, "Yard 2 is open!" with View yards.
  void Promise.all([import("@/ui/waves/WaveScreens"), import("@/game/waves/waveFeed")]).then(([{ waveResultPopup }, { requestWaveCard }]) => {
    (globalThis as Record<string, unknown>)["__brukwarYardOpenPreview"] = (wave = 5) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      if (!modal) return null;
      const result = {
        id: "preview", tribe: "wave", at: 0, defended: false, health: 0.8, stolen: { r1: 0, r2: 0, r3: 0, r4: 0 }, shiny: 0, damaged: [1], housedLost: 0,
        wave: { event: "brukwar", run: "preview", wave, waves: 25, firstBonusWave: 26, totemType: null, beaten: true, surrendered: false, next: wave < 25 ? wave + 1 : null, glimmers: 5 },
      } as Parameters<typeof waveResultPopup>[0];
      const popup = waveResultPopup(result, { onNext: () => undefined, onViewYards: () => requestWaveCard("yard") }, () => undefined).mount(modal);
      return () => popup.close();
    };
  });
  // Brukkarg's talk after a wave (24 Dec 2026): `__brukkargTalk(10)`, `__brukkargTalk(7, "lost")`, `(7, "gloat")`, `(25)`; nothing is sent.
  void import("@/ui/waves/brukkargTalkPreview").then(({ previewBrukkargTalk }) => {
    (globalThis as Record<string, unknown>)["__brukkargTalk"] = (...args: [number?, ("beaten" | "lost" | "gloat")?, ("modern" | "classic")?]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewBrukkargTalk(modal, ...args) : null;
    };
  });
  // The map's filter panel at its busiest (owner, 9 Dec 2026): `__mapFilterPreview("few" | "many" | "nav")`.
  void import("@/ui/maproom/mapFilterPreview").then(({ previewMapFilter }) => {
    (globalThis as Record<string, unknown>)["__mapFilterPreview"] = (kind?: Parameters<typeof previewMapFilter>[1]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewMapFilter(modal, kind) : null;
    };
  });
  // The outpost view's bonus chips at their busiest (owner, 9 Dec 2026), on the open yard's top bar.
  void import("@/ui/yard/outpostBonusPreview").then(({ previewOutpostBonus }) => {
    (globalThis as Record<string, unknown>)["__outpostBonusPreview"] = () => {
      const corner = document.querySelector<HTMLElement>(".hud--corner");
      return corner ? previewOutpostBonus(corner) : null;
    };
  });
  // Frostmaw's scene lock (storm-banner-mobile, 10 Dec 2026): its banner and greyed doors on the open
  // yard, as the scene shows them, for the layout check; returns its close.
  void import("@/ui/yard/WeatherLock").then(({ WeatherLock }) => {
    (globalThis as Record<string, unknown>)["__weatherLockPreview"] = () => {
      const content = document.querySelector<HTMLElement>(".overlay > .overlay__layer:not(.overlay__layer--modal, .overlay__layer--guide)");
      const root = document.querySelector<HTMLElement>("#game-root");
      if (!content || !root) return null;
      const lock = new WeatherLock();
      lock.show(content, root);
      return () => lock.hide();
    };
  });
  // The map's base window at its busiest (owner, 1 Dec 2026): `__baseWindowPreview("camp" | "destroyed" | "player")`.
  void import("@/ui/maproom/baseWindowPreview").then(({ previewBaseWindow }) => {
    (globalThis as Record<string, unknown>)["__baseWindowPreview"] = (state?: Parameters<typeof previewBaseWindow>[1]) => {
      const modal = document.querySelector<HTMLElement>(".overlay__layer--modal");
      return modal ? previewBaseWindow(modal, state) : null;
    };
  });
  // The attack screen's dock (owner, 18 Nov 2026): the real attack scene on the own yard.
  void import("@/game/attack/attackDockPreview").then(({ previewAttackDock }) => {
    (globalThis as Record<string, unknown>)["__attackDock"] = (
      kind?: "attack" | "baiter",
      army?: Readonly<Record<string, number>>,
    ) => previewAttackDock((scene) => app.goTo(scene), kind, army);
  });
}

// Vite replaces the module on save; tear the old app down so the canvas, the
// overlay and the ticker do not accumulate.
if (import.meta.hot) {
  import.meta.hot.dispose(() => app.destroy());
}
