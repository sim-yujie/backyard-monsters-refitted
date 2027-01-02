import type { StarterKitActions } from "@/api/yardStarterKit";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import { raidResultPopup } from "@/ui/raid/RaidScreens";
import { artUrl } from "@/artUrl";
import { currentWeekend, setWeekendCheckin, weekendCheckin, weekendNow, type WeekendRun } from "@/game/weekend";
import { monsterEntry } from "@/game/monsters/monsterCatalogue";
import type { LoginTip } from "@/game/loginPrompt/loginTips";
import type { YardUiBinding } from "@/game/yard/YardStore";
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import { CHRISTMAS_GIFT_TYPE, GIFT_TRIBE } from "@/game/gift/christmasGift";
import { askWontFit } from "@/ui/noticeBoard/claimAll";
import { GiftLetter } from "@/ui/gift/GiftLetter";
import { openAnnouncement } from "@/ui/announcements/AnnouncementDialog";
import { openRadioWindow } from "@/ui/radio/RadioWindow";
import { setDiscordLink } from "@/game/discord/discordLink";
import type { GoalView } from "@/api/goals";
import { openDiscordLink } from "@/ui/discord/DiscordLinkDialog";
import { GoalsPanel } from "@/ui/goals/GoalsPanel";
import { openWhatsNew } from "@/ui/events/WhatsNewDialog";
import { openWeekendPopup } from "@/ui/events/weekendUi";
import { openLoginPrompt } from "@/ui/loginPrompt/LoginPrompt";
import { openLevelUp } from "@/ui/yard/HudStatus";
import { StarterKitPicker } from "@/ui/yard/StarterKitPicker";
import { openWorkersBusyBox, type WorkersBusyModel } from "@/ui/yard/WorkersBusyBox";

/**
 * The pop-ups that open on their own, each at its busiest, for the window
 * sheet and the layout check (web/e2e/layout/windows.ts; window roll-out
 * batch 8, owner 18 Dec 2026: every window in beta 12, and the sheet never
 * photographed these): Level up, What's new, an announcement with a gift,
 * the weekend event with its check-in days, All workers busy with both
 * answers, and the Starter Kit picker. Each returns its close. A dev build or
 * the check's own build only (main.ts); nothing here reaches the server.
 */

type Close = () => void;

/** "Level up!" (or the Inferno's) at a two-figure level: `__levelUp(level?, inferno?)`. */
export const previewLevelUp = (modal: HTMLElement, level = 24, inferno = false): Close => {
  const popup = openLevelUp(modal, level, inferno);
  return () => popup.close();
};

/** The Notice Board's Claim All question, all four resources too many: `__claimAllAsk()`. */
export const previewClaimAllAsk = (modal: HTMLElement): Close => {
  void askWontFit(modal, { lost: { r1: 6_157_500, r2: 2_416_400, r3: 12_416_400, r4: 2_416_400 }, fitting: 3 });
  return () => modal.querySelector<HTMLButtonElement>(".claim-all-ask__actions > .btn:last-child")?.click();
};

/** The Christmas present's letter (beta 13) to the longest name from the longest tribe: `__giftLetter()`. */
export const previewGiftLetter = (modal: HTMLElement): Close => {
  const picture = resolveArt(CHRISTMAS_GIFT_TYPE, 1, ArtState.DEFAULT)?.top.url ?? "";
  const letter = new GiftLetter("WWWWWWWWWWWW", "Legionnaire", artUrl(picture), {
    onUnwrap: () => undefined,
    onClose: () => undefined,
  }).mount(modal);
  return () => letter.close();
};

/**
 * A trap's closing letter (beta 13) at its busiest, after a yard that did not
 * hold, or `held`; the present's, or the `horse`'s: `__trapLetter(held?, horse?)`.
 */
export const previewTrapLetter = (modal: HTMLElement, held = false, horse = false): Close => {
  const popup = raidResultPopup(
    {
      id: "r_preview",
      tribe: horse ? TROJAN_TRIBE : GIFT_TRIBE,
      at: 0,
      defended: held,
      health: held ? 0.96 : 0.42,
      stolen: held ? { r1: 0, r2: 0, r3: 0, r4: 0 } : { r1: 12_345_678, r2: 9_876_543, r3: 8_765_432, r4: 7_654_321 },
      shiny: 0,
      damaged: held ? [1, 2] : Array.from({ length: 48 }, (_, id) => id),
      housedLost: held ? 0 : 120,
      ...(horse ? {} : { from: "Legionnaire" }),
    },
    held ? null : { price: 1_250, blocked: null, buy: async () => null },
    () => undefined,
    "WWWWWWWWWWWW",
  ).mount(modal);
  return () => popup.close();
};

/** The real What's new cards (the shipped changelog): `__whatsNew()`. */
export const previewWhatsNew = (modal: HTMLElement): Close | null => {
  const popup = openWhatsNew({ container: modal });
  return popup ? () => popup.close() : null;
};

/** An announcement with a picture and an unclaimed gift, the first of two: `__announcement()`. */
export const previewAnnouncement = (modal: HTMLElement): Close => {
  const popup = openAnnouncement({
    container: modal,
    announcement: {
      id: 990_001,
      title: "Happy holidays, monster keepers!",
      body:
        "Thank you for playing through beta 11. Here is a little gift for the holidays: spend it on a speed-up or a new decoration.\n\nThe next update lands this weekend. See you in the yard!",
      imageIds: [1],
      shiny: 150,
      glimmers: 300,
      claimed: false,
    },
    imageUrl: () => artUrl("/whats-new/beta11-yard.webp"),
    step: { index: 0, total: 2 },
    claim: () => new Promise(() => undefined),
    openShop: () => undefined,
  });
  return () => popup.close();
};

/**
 * The login tip (beta 13): `__loginTip()`, a monster with a long name and its
 * building; `__loginUpgrade()`, a building with a long name and its levels.
 */
export const previewLoginTip = (modal: HTMLElement, upgrade = false): Close => {
  const tip = (
    upgrade
      ? { kind: "upgrade", building: { id: 1, type: 115, level: 5 }, monster: null, from: 5, to: 6 }
      : { kind: "hatchery", building: { id: 1, type: 13, level: 3 }, monster: monsterEntry("C17") }
  ) as unknown as LoginTip;
  const popup = openLoginPrompt(modal, { tip, onGo: () => undefined, onClose: () => undefined });
  return () => popup.close();
};

/** The weekend clock counts in seconds (`weekendNow`). */
const HOUR = 3_600;

/** The weekend event on its second day, day 1 checked in and today waiting: `__weekendPopup()`. */
export const previewWeekend = (modal: HTMLElement): Close => {
  const now = weekendNow();
  const run: WeekendRun = {
    id: "builders",
    title: "Builders' Weekend",
    line: "Upgrades cost 30% less",
    percent: 30,
    key: "preview-weekend",
    startsAt: now - 30 * HOUR,
    endsAt: now + 41 * HOUR,
    announceAt: now - 60 * HOUR,
    forced: false,
    checkinCoins: 50,
  };
  const active = currentWeekend().active;
  const kept = active ? weekendCheckin(active) : null;
  setWeekendCheckin({
    key: run.key,
    amount: 50,
    day: 2,
    days: 3,
    claimedToday: false,
    marks: [
      { day: 1, claimed: true },
      { day: 2, claimed: false },
      { day: 3, claimed: false },
    ],
    nextAt: now + 17 * HOUR,
  });
  const popup = openWeekendPopup({ container: modal, run, now, onCheckIn: () => new Promise(() => undefined) });
  return () => {
    popup.close();
    setWeekendCheckin(kept);
  };
};

const refused = async () => ({ ok: false as const, refusal: { message: "Preview" } });

/** A stand-in yard with every worker busy: what the two boxes read. */
const previewBinding = (modal: HTMLElement, busy = 3): YardUiBinding =>
  ({
    modal,
    store: {
      kind: "outpost",
      workers: { total: busy, busy },
      resources: { r1: 1_250_000, r2: 980_000, r3: 410_000, r4: 120_000 },
      credits: 1_840,
      yard: { buildings: [{ type: 112 }, { type: 1 }] },
      isRunning: () => false,
      subscribe: () => () => undefined,
      buy: refused,
      speedUp: refused,
    },
  }) as unknown as YardUiBinding;

/** "All workers busy" with both answers, three workers: `__workersBusy()`. */
export const previewWorkersBusy = (modal: HTMLElement): Close => {
  const model: WorkersBusyModel = {
    buyWorker: { price: 1_250, blocked: null },
    finish: { buildingId: 1, item: "SP4", price: 38, blocked: null },
  };
  const popup = openWorkersBusyBox(previewBinding(modal), undefined, undefined, model);
  return () => popup.close();
};

/** The Starter Kit picker on an outpost with buildings on it: `__starterKits()`. */
export const previewStarterKits = (modal: HTMLElement): Close => {
  const actions: StarterKitActions = { buy: refused } as unknown as StarterKitActions;
  const picker = new StarterKitPicker({
    binding: previewBinding(modal),
    actions,
    freeKit: async () => false,
  }).mount(modal);
  return () => picker.close();
};

/** The account menu open while connecting Discord pays: `__discordMenu()`. */
export const previewDiscordMenu = (): Close => {
  setDiscordLink({ available: true, linked: false, name: null, shiny: 100 });
  const button = [...document.querySelectorAll<HTMLElement>(".account-menu__button")].find((one) => one.offsetParent !== null);
  button?.click();
  return () => {
    if (button?.getAttribute("aria-expanded") === "true") button.click();
    setDiscordLink(null);
  };
};

/** Goals with "Fan-Tastic" still open, and its Connect button: `__goalsDiscord()`. */
export const previewGoalsDiscord = (container: HTMLElement): Close => {
  const goal = (id: string, name: string, description: string, r1: number, extra: Partial<GoalView> = {}): GoalView => ({
    id, order: 1, name, description, reward: { r1, r2: r1, r3: 0, r4: 0 }, status: "open", ...extra,
  });
  const panel = new GoalsPanel({ onClaim: () => undefined, onRetry: () => undefined, onClose: () => undefined }).mount(container);
  panel.render({
    kind: "list",
    goals: [
      goal("U1", "Next Level", "Upgrade any building to Level 2.", 4_000),
      goal("T1", "Sniper Tower", "Build a Sniper Tower.", 2_000),
      goal("FAN", "Fan-Tastic", "Join our Discord.", 0, { shiny: 100, connect: "discord" }),
    ],
    figures: new Map(),
    claiming: null,
    refusal: null,
  });
  return () => panel.close();
};

const DISCORD_CODE = { code: "WMQW-MWQM", seconds: 600, channel: "https://discord.com/channels/1/2" } as const;

/**
 * "Connect Discord": the offer, or `refused` with its longest words and both
 * buttons: `__discordLink()`, `__discordRefused()`. With the code way: the
 * offer after coming back unconnected, and the code itself, widest letters:
 * `__discordCodeOffer()`, `__discordCode()`.
 */
export const previewDiscordLink = (modal: HTMLElement, state: "offer" | "refused" | "codeOffer" | "code" = "offer"): Close => {
  const popup = openDiscordLink({
    container: modal,
    view: { available: true, linked: false, name: null, shiny: 100, code: state === "codeOffer" || state === "code" ? DISCORD_CODE.channel : null },
    go: () => undefined,
    ...(state === "codeOffer" && { step: { kind: "offer", notYet: true } as const }),
    ...(state === "code" && { step: { kind: "code", code: DISCORD_CODE, notYet: true } as const }),
    ...(state === "refused" && {
      step: { kind: "refused", words: "You started this with another game account. Sign in to that one, or start again here.", again: true } as const,
    }),
  });
  return () => popup.close();
};

/**
 * The Radio Tower's window (`ui/radio/RadioWindow.ts`): connected with quiet
 * hours on; paused with the longest words and a full day; or before
 * connecting: `__radioTower()`, `__radioPaused()`, `__radioOffer()`; that
 * with the code way, and the code: `__radioCodeOffer()`, `__radioCode()`.
 */
export const previewRadioTower = (modal: HTMLElement, state: "connected" | "paused" | "offer" | "off" | "codeOffer" | "code" = "connected"): Close => {
  const popup = openRadioWindow({
    container: modal,
    timeZone: "America/Argentina/Buenos_Aires",
    go: () => undefined,
    ...(state === "codeOffer" && { code: true as const }),
    ...(state === "code" && { code: DISCORD_CODE }),
    view: {
      available: true,
      discord: state === "offer" || state === "codeOffer" || state === "code" ? null : "a_very_long_discord_username_1234",
      on: state !== "off",
      test: state === "paused" ? "lost" : "arrived",
      paused: state === "paused" ? "blocked" : null,
      kinds: { attacks: true, mail: true, buildings: true, friends: false, monsters: false, protection: false, events: false },
      daily: 10,
      dailyChoices: [5, 10, 20],
      kept: { 5: 2, 10: 3, 20: 5 },
      sentToday: 3,
      quiet: { on: true, from: 1380, to: 480 },
    },
  });
  return () => popup.close();
};
