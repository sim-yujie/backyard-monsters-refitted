import { setText } from "@/ui/setText";
import { HudStatus } from "./yard/HudStatus";
import type { SettingsPlace } from "@/app/settingsReopen";
import { OutpostBonus, outpostBonusModel } from "./yard/OutpostBonus";
import { tutTarget, TutTarget } from "@/game/guide/targets";
import { setAvatar } from "@/api/account";
import { getSession } from "@/api/auth";
import { watchOwnCard, watchOwnPhoto } from "@/api/ownPhoto";
import { openOwnCard } from "@/ui/card/ownCard";
import type { Friend } from "@/api/friends";
import type { ResourceCaps, Resources } from "@/api/types";
import { avatarOf, pickedAvatar, type AvatarId } from "@/game/avatars";
import { loadShinyLock, onShinyLock, shinyLocked, SHINY_LOCK_TEXT } from "@/game/shinyLock";
import { incomePerHour } from "@/game/yard/incomeRate";
import { nextWorkerJob } from "@/game/yard/jobs";
import { actionKey, YardChangeReason, type YardChange, type YardUiBinding } from "@/game/yard/YardStore";
import { PACK_LABELS, packGroupFor, PACK_RESOURCES, type PackGroup, type PackResource } from "@/game/yard/resourcePacks";
import { levelProgress } from "@/game/yard/experience";
import { AccountMenu, type AccountMenuOptions } from "./AccountMenu";
import { AchievementsDoor } from "./achievements/AchievementsDoor";
import { friendsStore } from "@/game/friends/friendsStore";
import { FriendsDoor } from "./friends/FriendsDoor";
import { modalLayer, openWhatsNew } from "./events/WhatsNewDialog";
import { dismissAnnouncement, fetchAnnouncements } from "@/api/announcements";
import { openNews } from "./announcements/AnnouncementDialog";
import { markShownOnThisPage } from "@/game/announcements/announcementQueue";
import { openLeaderboard } from "./leaderboard/LeaderboardDialog";
import { openBugReport } from "./bugReport/BugReportDialog";
import { AMOUNT_CHANGE_SIGNS } from "./amountChange";
import { formatAmount, formatBarAmount, formatCompact, formatShort } from "./format";
import { gameIcon } from "./gameIcon";
import { coinBalance, onCoinBalance } from "@/game/eventCoins";
import { coinAmount, coinWords } from "./events/coinUi";
import { lockArt } from "./lockArt";
import { RESOURCE_KEYS, RESOURCE_NAMES, resourceAmount, resourceName, restyleIcon, type ResourceKey } from "./resourceIcon";
import { ShinyButton } from "./yard/ShinyButton";
import { artUrl } from "../artUrl";

/**
 * The persistent top bar: resource readouts on the left, a scene switcher on
 * the right.
 *
 * Each readout is the resource's icon (issue #93) and the amount, in full up
 * to 99,999 and short past it, "475.9K" or "11.1B" (`formatBarAmount`; owner,
 * 15 Nov 2026: the full "10,874,100" was long and cluttered). When the bar is
 * too narrow for every readout — a phone — it drops the brand, then the caps,
 * rather than wrap or scroll; see {@link HudFit}. A short amount
 * hides small changes on a big pool, so every readout also carries the exact
 * figure (issue #92): as its tooltip and accessible name for a mouse or a
 * screen reader, and in a small bubble on a tap for a finger, which has no
 * hover. A change of amount floats its difference beside the readout for a
 * moment, so a 5M bomb out of 11B is still seen to cost something.
 *
 * On the player's own yard the scene hands over a binding (`bindYard`), and
 * the bar adds what only that yard knows (issue #100, design §3.1): each
 * resource's storage cap as "amount / cap" with a thin fill bar that turns
 * amber when the silo is full, with the painted "storage full" mark on the
 * pile and, in the corner, "15M/15M" (the text cut, 28 Oct); a Workers
 * control (the worker and "free/total") that goes
 * to the job finishing soonest. (Damaged buildings get Flash's "Call the
 * repairman!" window, `game/yard/plugins/damageWindow.ts`, design §5.5.) The
 * map, the attack screen and a foreign yard have no binding and show the
 * amounts alone. On the main yard each resource also carries what the player
 * makes of it an hour, "+12,400/h" (#280, `incomeRate.ts`), dimmed while
 * its silo is full, since that income is lost. In an outpost the amounts and caps are the main yard's pool,
 * as the server sends them. On the Inferno yard the four are Bone, Coal,
 * Sulfur and Magma, with the Inferno purse and its cap (WP 1.19,
 * `resourceIcon.ts`'s realm), and the income line of its own harvesters at
 * the Inferno's rates (Flash's resource bubble gave the Inferno's rate too).
 *
 * The yard lays it out as its `corner` (the HUD redesign, #171, option B:
 * "a game, not a dashboard"): no brand and no screen tabs, the readouts and
 * Workers in one glass bar at the top left, each amount over its thin fill
 * bar, and the Account menu as a pill at the top right with the player's name
 * and critter, and their level under the name while an own yard is bound
 * (#192). On a phone the name and critter lead the top row with Workers
 * and Shiny at its end, and the four resources share the row under it in
 * short amounts.
 *
 * Event coins (beta 7, tester 8 Nov 2026) sit right after Shiny, so a player
 * sees the balance while shopping for decorations: shown once the server has
 * sent a balance (`game/eventCoins.ts`), and on the own yard a tap opens the
 * Build window's Decorations tab. On a phone they take the top row's last
 * place and the name gives way to the critter alone (`yard-hud.css`). The yard's buttons (Build, Collect all, Monsters, Layout,
 * Map, the yard switcher) are the yard's own round buttons (`YardDock`).
 */

/**
 * How much the bar shows, most first. {@link Hud} takes the first level at
 * which the readouts fit beside the scene switcher, measured again whenever
 * an amount, a cap or the window's width changes.
 */
export const HudFit = {
  /** Brand, every amount in full, and the caps beside them. */
  FULL: "full",
  /** The brand and the word "Workers" give their room to the readouts. */
  NO_BRAND: "no-brand",
  /** Caps leave the text for the tooltip and the bubble; the fill bars stay. */
  NO_CAPS: "no-caps",
  /**
   * The narrow bar's last level, the phone's corner always: the per-hour
   * rates and amounts as at every level (`formatBarAmount`), the caps and the
   * full silo's "15M/15M" gone. The tap bubble stays exact.
   */
  COMPACT: "compact",
} as const;
export type HudFit = (typeof HudFit)[keyof typeof HudFit];

const FIT_ORDER: readonly HudFit[] = [HudFit.FULL, HudFit.NO_BRAND, HudFit.NO_CAPS, HudFit.COMPACT];

/** What a full silo's readout says on hover and in its bubble (design §3.1). */
export const FULL_NOTE = "Full: new income is lost. Build or upgrade Storage Silos.";

/** {@link FULL_NOTE} on the Inferno yard, whose storage is the Resource Pod. */
export const INFERNO_FULL_NOTE = "Full: new income is lost. Build or upgrade Resource Pods.";

/**
 * "15M/15M": a full silo's readout on the yard (the text cut, 28 Oct). Both
 * figures are the cap, so the digits say nothing the fill bar does not; the
 * exact amounts stay in the tooltip and the tap bubble. A whole ".0" is
 * dropped ("15M", not "15.0M") to keep it short, and like every bar amount it
 * rounds down ("23M", not "23.1M", for 23,050,000).
 */
export const fullText = (amount: number, cap: number): string => `${formatShort(amount)}/${formatShort(cap)}`;

/**
 * "+12,400/h" or "+475.9K/h": a resource's income an hour (#280), spelled as
 * the amount above it is (`formatBarAmount`).
 */
export const formatRate = (perHour: number): string => `+${formatBarAmount(perHour)}/h`;

/** The worker art: the orange builder with the hammer and the hard hat. */
const WORKER_ICON_URL = artUrl("/assets/archived/worker.v1.png");

/** How full a silo is: the fill bar's share, and whether new income is lost. */
export interface CapState {
  /** 0 to 1. */
  readonly fraction: number;
  readonly full: boolean;
}

/**
 * A readout's fill against its cap, or null when there is nothing to draw: no
 * cap known (the map, a foreign yard, a yard before its first `state`
 * answer) or no amount yet. Full at the cap, not only over it: at the cap the
 * next twig harvested is already lost.
 */
export const capState = (amount: number | undefined, cap: number | undefined): CapState | null => {
  if (amount === undefined || cap === undefined || !(cap > 0)) return null;
  const whole = Math.floor(amount);
  return { fraction: Math.min(1, Math.max(0, whole / cap)), full: whole >= cap };
};

export interface HudSceneOption {
  id: string;
  label: string;
}

export interface HudOptions {
  scenes: HudSceneOption[];
  onSceneSelect: (id: string) => void;
  /**
   * With it, the bar ends in the Account menu (who is signed in, and Log out;
   * issue #173); Log out runs this.
   */
  onSignOut?: () => void;
  /** The name the Account menu shows; the signed-in session's by default. */
  accountName?: string | null;
  /** Show the signed-in account badge with the menu disabled. */
  accountDisabled?: boolean;
  /** An event with its own economy: the menu keeps only settings, sound and log out. */
  accountBasics?: boolean;
  /** Keep the currency readouts visible without opening shops or resource offers. */
  spendingDisabled?: boolean;
  /**
   * "bar" (default): one bar across the top with the brand and the screen
   * tabs. "corner": the yard's (#171), see the class comment.
   */
  layout?: "bar" | "corner";
  /**
   * Before the achievements screen opens from the Account menu (issue #204):
   * the scene closes whatever else docks where it does.
   */
  onAchievementsOpen?: () => void;
  /**
   * The Friends list's Visit (issue #372): the scene opens the friend's yard.
   * Without it the list has no Visit button.
   */
  onVisitFriend?: (friend: Friend) => void;
  /**
   * The Friends list's Message: the scene opens its mailbox on a new message
   * to the friend. Without it the list has no Message button.
   */
  onMessageFriend?: (friend: Friend) => void;
  /**
   * false: no Glimmers readout. The map leaves it off (owner, 15 Nov 2026):
   * Glimmers buy decorations, which only the yard has. Shown by default.
   */
  coins?: boolean;
}

/** At or under this width the corner layout is the phone's (`yard-hud.css`). */
const PHONE_QUERY = "(max-width: 620px)";

/**
 * On the corner when its readouts overflow even at {@link HudFit.COMPACT}:
 * the account pill drops its name (`yard-hud.css`), see {@link Hud.fit}.
 */
export const NAMELESS_CLASS = "hud--nameless";

/**
 * An upright iPad or Split View: the corner's readouts take two rows
 * (yard-hud.css, "A tablet"), which never overflow and so cannot be measured;
 * the short amounts, as on a phone, so the four fit the top row.
 */
export const TABLET_ROWS_QUERY = "(min-width: 620.02px) and (max-width: 900px) and (min-height: 500.02px)";

/**
 * A tapped resource's three Shiny offers in its bubble (Flash's "+" beside
 * each resource, `UI_TOP.as:526-536`, issue #393): the buttons survive every
 * refill, so an armed one stays armed while the amounts tick.
 */
interface BubbleOffers {
  /** The offers' items joined ("BR11,BR12,BR13"): another realm's are other buttons. */
  readonly items: string;
  readonly row: HTMLElement;
  readonly buttons: Map<string, ShinyButton>;
  /** A refusal's words, under the buttons. */
  readonly note: HTMLElement;
}

/** How long a tapped readout's exact-amount bubble stays up on its own. */
const EXACT_LIFETIME_MS = 5000;

/** How long a change float lives; the animation is a little shorter. */
const FLOAT_LIFETIME_MS = 1800;
/** The Glimmers readout's float, keyed beside the resources' (`data-resource`). */
const COINS_FLOAT = "coins";

/**
 * How long a readout takes to count to a new amount unless told otherwise:
 * the Flash bar's tween, linear (`client/scripts/UI_TOP.as:798-826`). A
 * bank's count runs across its whole flight instead (#208).
 */
export const COUNT_MS = 500;

/** Gap between a readout and its bubble. */
const OFFSET_PX = 8;

/**
 * "−5.0M" or "+120": a change as the float shows it, signed like every other
 * gain or loss (`amountChange.ts`, U+2212 rather than a hyphen). Short on
 * purpose: it is on screen for a second and only says how big.
 */
export const formatDelta = (delta: number): string =>
  `${AMOUNT_CHANGE_SIGNS[delta < 0 ? "loss" : "gain"]}${formatCompact(Math.abs(delta))}`;

/** "11,158,040,000": an amount in full, the same in every locale (`formatAmount`). */
export const formatExact = (amount: number): string => formatAmount(amount);

/**
 * "Twigs: 11,158,040,000", the readout's tooltip and accessible name; with a
 * cap, "Twigs: 15,000,000 of 23,050,000".
 */
export const exactLabel = (key: ResourceKey, amount: number | undefined, cap?: number): string => {
  const name = RESOURCE_NAMES[key];
  if (amount === undefined) return `${name}: not known yet`;
  return cap === undefined
    ? `${name}: ${formatExact(amount)}`
    : `${name}: ${formatExact(amount)} of ${formatExact(cap)}`;
};

/** "Making 12,400 an hour.", the income line's part of the tooltip and the bubble (#280). */
export const rateNote = (perHour: number): string => `Making ${formatExact(perHour)} an hour.`;

/** "2/5" free of total, and the Workers control's tooltip. */
export const workersText = (free: number, total: number): { value: string; label: string } => ({
  value: `${free}/${total}`,
  label:
    free >= total
      ? `Workers: all ${total} free.`
      : `Workers: ${free === 0 ? "none" : free} of ${total} free. Click to go to the job that finishes soonest.`,
});

interface Readout {
  readonly key: ResourceKey;
  readonly button: HTMLButtonElement;
  readonly value: HTMLElement;
  /** " / 23,050,000"; empty without a cap. */
  readonly capText: HTMLElement;
  /** The fill bar's track and fill; hidden without a cap. */
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
  /** "+12,400/h" under the amount; hidden off the main yard (#280). */
  readonly rate: HTMLElement;
  /** The painted "storage full" mark on the pile, shown while the silo is full. */
  readonly fullMark: HTMLElement;
  /** Shiny only: the padlock shown instead of the number while Shiny Lock is on (bug report #10). */
  readonly lockMark: Element | null;
  amount: number | undefined;
  cap: number | undefined;
  /** Income an hour, on the main yard only. */
  perHour: number | undefined;
  /**
   * How far the readout is behind `amount` while a bank's balls fly (#208):
   * credited but not landed yet. Below zero while balls thrown on the press
   * land before the server has credited them.
   */
  held: number;
  /** Banks thrown but not answered yet: a rise meanwhile is theirs and floats nothing. */
  expecting: number;
  /** The amount on show while counting, or null to show the target. */
  shown: number | null;
  /** The count in progress: from, to, its start (`performance.now()`) and length. */
  count: { from: number; to: number; start: number; ms: number } | null;
}

export class Hud {
  readonly element: HTMLElement;

  private readonly list: HTMLElement;
  private readonly readouts = new Map<ResourceKey, Readout>();
  private readonly sceneButtons = new Map<string, HTMLButtonElement>();
  private bubble: HTMLElement | null = null;
  private bubbleFor: ResourceKey | null = null;
  private bubbleTimer: number | undefined;
  private offers: BubbleOffers | null = null;
  private readonly floats = new Set<HTMLElement>();
  private yardBinding: YardUiBinding | null = null;
  /** What a full readout says: {@link INFERNO_FULL_NOTE} while the Inferno yard is bound. */
  private fullNote = FULL_NOTE;
  private unsubscribeYard: (() => void) | null = null;
  /** Protection time, level bar and running boosts under the corner bar. */
  private status: HudStatus | null = null;
  /** The own outpost's bonus button in the row under the bar (`OutpostBonus.ts`). */
  private outpostBonus: OutpostBonus | null = null;
  private readonly workers: HTMLElement;
  private readonly workersButton: HTMLButtonElement;
  private readonly workersName: HTMLElement;
  private readonly workersValue: HTMLElement;
  /** The yard's corner layout (#171) rather than the bar. */
  private readonly corner: boolean;
  private readonly accountDisabled: boolean;
  private readonly spendingDisabled: boolean;
  private accountMenu: AccountMenu | null = null;
  /** The achievements screen behind the Account menu's item; null without the menu. */
  private achievementsDoor: AchievementsDoor | null = null;
  /** The Friends screen behind the Account menu's item (#370); null without the menu. */
  private friendsDoor: FriendsDoor | null = null;
  private fitted: HudFit = HudFit.FULL;
  /** The constructor has made every element {@link fit} touches; until then a refit waits for `mount`. */
  private built = false;
  /** The animation frame counting a readout up, or 0. */
  private frame = 0;
  /** Shiny Lock is on: the Shiny counter shows a padlock, not the 0 the server sends (`game/shinyLock.ts`). */
  private locked = shinyLocked();
  private readonly unwatchLock: () => void;
  /** Stops the account badge following the player's profile photo. */
  private unwatchPhoto: () => void = () => undefined;
  /** The event coin readout after Shiny, hidden until a balance is known. */
  private readonly coins: { readonly item: HTMLElement; readonly button: HTMLButtonElement };
  /** The Glimmers readout is wanted here (`HudOptions.coins`); the map leaves it off. */
  private readonly showCoins: boolean;
  private readonly unwatchCoins: () => void;

  constructor(options: HudOptions) {
    this.corner = options.layout === "corner";
    this.accountDisabled = options.accountDisabled === true;
    this.spendingDisabled = options.spendingDisabled === true;
    if (this.spendingDisabled) this.locked = false;
    this.element = document.createElement("header");
    this.element.className = this.corner ? "hud hud--corner" : "hud";
    this.element.dataset["fit"] = HudFit.FULL;
    // Listened for from the start rather than on `mount`: the map places the
    // bar itself (`MapRoomUi`) and never calls `mount`.
    window.addEventListener("resize", this.onResize);

    const brand = document.createElement("span");
    brand.className = "hud__brand";
    brand.textContent = "Backyard Monsters";

    const resources = document.createElement("ul");
    resources.className = "hud__resources";
    resources.setAttribute("aria-label", "Resources");
    this.list = resources;

    for (const key of [...RESOURCE_KEYS, "shiny"] as const) {
      const item = document.createElement("li");
      item.className = `hud__resource hud__resource--${key}`;

      // A button so a tap and the keyboard can ask for the exact amount; the
      // icon is decorative because the button's own label names the resource.
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hud__resource-button";
      button.dataset["resource"] = key;
      button.disabled = this.spendingDisabled && key === "shiny";
      if (key === "shiny") tutTarget(button, TutTarget.HUD_SHINY);
      const amount = resourceAmount(key, "—", { decorative: true });
      const value = amount.querySelector<HTMLElement>(".res-amount__value")!;
      value.classList.add("hud__resource-value");
      const capText = document.createElement("span");
      capText.className = "hud__resource-cap";
      const bar = document.createElement("span");
      bar.className = "hud__cap-bar";
      bar.setAttribute("aria-hidden", "true");
      bar.hidden = true;
      const fill = document.createElement("span");
      fill.className = "hud__cap-fill";
      bar.append(fill);
      const rate = document.createElement("span");
      rate.className = "hud__rate";
      rate.setAttribute("aria-hidden", "true");
      rate.hidden = true;
      // The button's own label says "Full: new income is lost", so the mark is
      // a picture only.
      const fullMark = gameIcon("storagefull", { size: 16, decorative: true, className: "hud__full-mark" });
      fullMark.hidden = true;
      const lockMark = key === "shiny" ? lockArt(20, "hud__lock-mark") : null;
      lockMark?.setAttribute("hidden", "");
      // Beside the Shiny picture, where the number sits.
      if (lockMark) value.after(lockMark);
      button.append(amount, capText, fullMark, bar, rate);
      // On the own yard the Shiny counter is the Shop's door (§8.2); the
      // Shop's header then shows the exact balance.
      button.addEventListener("click", () => {
        // While Shiny Lock is on a tap says why there is a padlock, not the Shop.
        const openShop = key === "shiny" && !this.locked ? this.shopOpener() : null;
        if (openShop) {
          this.hideExact();
          openShop();
        } else {
          this.toggleExact(key);
        }
      });

      item.append(button);
      resources.append(item);
      const readout: Readout = {
        key,
        button,
        value,
        capText,
        bar,
        fill,
        rate,
        fullMark,
        lockMark,
        amount: undefined,
        cap: undefined,
        perHour: undefined,
        held: 0,
        expecting: 0,
        shown: null,
        count: null,
      };
      this.readouts.set(key, readout);
      this.label(readout);
    }
    this.showCoins = options.coins !== false;
    this.coins = this.coinReadout();
    resources.append(this.coins.item);
    // A change of balance floats "+N" / "-N" as the resources do; the first
    // balance (or the first after a sign-out) is the purse arriving and floats nothing.
    this.unwatchCoins = onCoinBalance((balance, before) =>
      this.renderCoins(before === null || this.spendingDisabled ? 0 : balance - before),
    );
    this.renderCoins();

    // Workers: only on the player's own yard, so hidden until a binding comes.
    // Beside the readout list rather than in it, so on a phone, where the list
    // takes a row of its own, it stays up with the screen buttons.
    this.workers = document.createElement("div");
    this.workers.className = "hud__workers";
    this.workers.hidden = true;
    this.workersButton = document.createElement("button");
    this.workersButton.type = "button";
    this.workersButton.className = "hud__resource-button hud__workers-button";
    const workerIcon = document.createElement("span");
    workerIcon.className = "hud__workers-icon";
    workerIcon.setAttribute("aria-hidden", "true");
    workerIcon.style.backgroundImage = `url("${WORKER_ICON_URL}")`;
    this.workersName = document.createElement("span");
    this.workersName.className = "hud__workers-name";
    this.workersName.textContent = "Workers";
    this.workersValue = document.createElement("span");
    this.workersValue.className = "hud__resource-value";
    this.workersButton.append(workerIcon, this.workersName, this.workersValue);
    this.workersButton.addEventListener("click", () => this.goToNextJob());
    this.workers.append(this.workersButton);
    // The corner's Workers is the icon and "5/5", as the mock-up draws it.
    this.workersName.hidden = this.corner;

    const spacer = document.createElement("div");
    spacer.className = "hud__spacer";

    const scenes = document.createElement("nav");
    scenes.className = "hud__scenes";
    scenes.setAttribute("aria-label", "Screens");

    for (const scene of options.scenes) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn--ghost hud__scene-button";
      button.textContent = scene.label;
      button.addEventListener("click", () => options.onSceneSelect(scene.id));
      scenes.append(button);
      this.sceneButtons.set(scene.id, button);
    }

    if (this.corner) {
      // One glass bar holds the readouts and Workers (yard-hud.css).
      const bar = document.createElement("div");
      bar.className = "hud__bar";
      bar.append(resources, this.workers);
      this.element.append(bar);
    } else {
      this.element.append(brand, resources, this.workers, spacer, scenes);
    }

    if (options.onSignOut || this.accountDisabled) {
      const session = getSession();
      this.accountMenu = new AccountMenu({
        ...(options.accountBasics
          ? {
              event: true,
              ...(session && { userid: session.userId }),
              onReportBug: () => void openBugReport({ container: modalLayer(), signedIn: true }),
            }
          : !this.accountDisabled && this.accountActions(options, session?.userId ?? null)),
        disabled: this.accountDisabled,
        name: options.accountName === undefined ? session?.username : options.accountName,
        onSignOut: options.onSignOut ?? (() => undefined),
        variant: this.corner ? "pill" : "button",
        ...(session && {
          avatar: {
            current: avatarOf(session.picSquare, session.userId),
            picked: pickedAvatar(session.picSquare) !== null,
            onPick: async (id: AvatarId) => {
              if (!this.accountDisabled) await setAvatar(id);
            },
          },
        }),
      });
      this.element.append(this.accountMenu.element);
      this.accountMenu.setFriendsCount(friendsStore.waiting);
      // An uploaded profile photo shows on the badge in place of the critter.
      if (session) {
        const stopPhoto = watchOwnPhoto(session.userId, (url) => this.accountMenu?.setPhoto(url));
        // The pill wears the player's card: banner and title (beta 12).
        const stopCard = watchOwnCard(session.userId, (card) => this.accountMenu?.setCard(card));
        this.unwatchPhoto = () => {
          stopPhoto();
          stopCard();
        };
      }
    }

    // Last, once every element exists: `loadShinyLock` can turn a lock left
    // from the previous sign-in off at once, which refits the bar from inside
    // this constructor. Earlier, that refit met no Workers control yet and threw
    // on phones (bug report 46, "My game keeps on crashing").
    this.built = true;
    this.unwatchLock = this.spendingDisabled ? (() => undefined) : onShinyLock((on) => this.applyShinyLock(on));
    const shinyReadout = this.readouts.get("shiny");
    if (shinyReadout) this.render(shinyReadout);
    if (!this.spendingDisabled) loadShinyLock();
  }

  private accountActions(options: HudOptions, userid: number | null): Partial<AccountMenuOptions> {
    // Docked beside the HUD, in whatever the scene put it in.
    const door = new AchievementsDoor({
      container: () => this.element.parentElement,
      onOpen: () => {
        this.friendsDoor?.close();
        options.onAchievementsOpen?.();
      },
      onClosedWithFocus: () => this.accountMenu?.focus(),
    });
    this.achievementsDoor = door;
    // The Friends screen docks where the achievements screen does (#370).
    const friends = new FriendsDoor({
      container: () => this.element.parentElement,
      onOpen: () => {
        door.close();
        options.onAchievementsOpen?.();
      },
      onClosedWithFocus: () => this.accountMenu?.focus(),
      onCount: (waiting) => this.accountMenu?.setFriendsCount(waiting),
      ...(options.onVisitFriend && { onVisit: options.onVisitFriend }),
      ...(options.onMessageFriend && { onMessage: options.onMessageFriend }),
    });
    this.friendsDoor = friends;
    return {
      ...(userid !== null && { userid }),
      onAchievements: () => void door.open(),
      onFriends: () => void friends.open(),
      onLeaderboard: () => void openLeaderboard({ container: modalLayer(), userId: userid }),
      onWhatsNew: () => void openWhatsNew({ container: modalLayer() }),
      onNews: () =>
        void openNews({
          container: modalLayer(),
          load: async () => (await fetchAnnouncements()).announcements,
          onSeen: (ids) => {
            markShownOnThisPage(ids);
            for (const id of ids) void dismissAnnouncement(id).catch(() => undefined);
          },
        }),
      onReportBug: () => void openBugReport({ container: modalLayer(), signedIn: true }),
      // The menu's top row is the player's own card (beta 12): it opens "Your card".
      ...(userid !== null && { onCard: () => void openOwnCard(userid) }),
    };
  }

  /** Storage for a scene with its own economy and no ordinary yard binding. */
  setStorageCaps(caps: ResourceCaps): void {
    for (const key of RESOURCE_KEYS) {
      const readout = this.readouts.get(key);
      if (!readout || readout.cap === caps[key]) continue;
      readout.cap = caps[key];
      this.render(readout);
      this.label(readout);
      if (this.bubbleFor === key) this.fillExact(readout);
    }
    this.fit();
  }

  /** Income an hour for a scene with its own economy, as {@link setStorageCaps}; null hides the line. */
  setIncome(perHour: ResourceCaps | null): void {
    for (const key of RESOURCE_KEYS) {
      const readout = this.readouts.get(key);
      if (!readout || readout.perHour === perHour?.[key]) continue;
      readout.perHour = perHour?.[key];
      this.render(readout);
      this.label(readout);
      if (this.bubbleFor === key) this.fillExact(readout);
    }
    this.fit();
  }

  /**
   * Updates the resource readouts. Missing keys are left as they were.
   *
   * A readout that already showed a number and now shows a different one
   * floats the difference; the first number a readout gets does not, because
   * that is the pool arriving rather than changing. `float: false` sets the
   * amounts without floating: the outpost income's 10 s ticks just climb, as
   * Flash's bar did (#207).
   */
  setResources(resources: Resources, shiny?: number, options: { float?: boolean } = {}): void {
    const changes: [Readout, number][] = [];
    for (const key of [...RESOURCE_KEYS, "shiny"] as const) {
      const change = this.setAmount(key, key === "shiny" ? shiny : resources[key]);
      // A locked counter shows a padlock: the drop to the server's 0 floats nothing.
      if (change && !(key === "shiny" && this.locked)) changes.push(change);
    }
    // Refit before floating, so each float starts where its readout now is.
    this.fit();
    if (options.float === false) return;
    for (const [readout, delta] of changes) this.float(readout.key, readout.value, delta);
  }

  /*
   * A bank's balls (#208, `game/yard/bankShow.ts`). The balls leave on the
   * press; each landing counts its readout up ({@link deliver}); the server's
   * credit, when it comes, is held back so the readout does not jump
   * ({@link hold}); and what the prediction got wrong is counted in, or out,
   * once the last ball is down. Every amount a bank holds it also delivers,
   * so the readouts end on the pool.
   */

  /** A bank was thrown (+1) or answered (−1): while one waits, a rise floats nothing. */
  expectBank(key: ResourceKey, change: 1 | -1): void {
    const readout = this.readouts.get(key);
    if (readout) readout.expecting = Math.max(0, readout.expecting + change);
  }

  /** Puts `amount` between the pool and the readout, at once; negative gives it back at once. */
  hold(key: ResourceKey, amount: number): void {
    const readout = this.readouts.get(key);
    if (!readout || amount === 0) return;
    readout.held += amount;
    if (readout.count) readout.count.to = this.target(readout) ?? readout.count.to;
    else this.render(readout);
  }

  /**
   * Counts a readout up by `amount` (down, when negative) from what it shows
   * now, over `ms`.
   */
  deliver(key: ResourceKey, amount: number, ms: number = COUNT_MS): void {
    const readout = this.readouts.get(key);
    if (!readout || amount === 0) return;
    const from = readout.shown ?? this.target(readout);
    readout.held -= amount;
    if (from !== undefined) this.countTo(readout, from, ms);
  }

  /** Floats a bank's whole amount beside a readout, as a change of amount floats. */
  showChange(key: ResourceKey, delta: number): void {
    const readout = this.readouts.get(key);
    if (readout && delta !== 0) this.float(readout.key, readout.value, delta);
  }

  /**
   * Floats `delta` in a lane just under the readout's cell, centred on it,
   * fading where it appears rather than rising through the digits (astra's
   * review of Help all, 15 Nov 2026: on a phone the usual float sat on the
   * numbers). Replaces the readout's float, if one is up.
   */
  floatBelow(key: ResourceKey, delta: number): void {
    const readout = this.readouts.get(key);
    if (!readout || delta === 0 || this.readoutsHidden) return;
    this.dropFloat(key);
    const float = document.createElement("span");
    float.className = `hud__delta hud__delta--lane hud__delta--${delta < 0 ? "down" : "up"}`;
    float.dataset["resource"] = key;
    float.setAttribute("aria-hidden", "true");
    float.textContent = formatDelta(delta);
    const box = readout.button.getBoundingClientRect();
    float.style.left = `${Math.round(box.left + box.width / 2)}px`;
    float.style.top = `${Math.round(box.bottom + 3)}px`;
    document.body.append(float);
    this.floats.add(float);
    const remove = (): void => {
      float.remove();
      this.floats.delete(float);
    };
    float.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, FLOAT_LIFETIME_MS);
  }

  /**
   * A friend's yard has no readouts (`friends/visitReward.ts`): they stay in
   * the bar, hidden by `hud--no-readouts`, so amounts keep adding up for the
   * way home; nothing floats from a readout nobody sees.
   */
  setReadoutsHidden(on: boolean): void {
    this.element.classList.toggle("hud--no-readouts", on);
  }

  private get readoutsHidden(): boolean {
    return this.element.classList.contains("hud--no-readouts");
  }

  /** A readout's cell lights up for a moment: something just landed in it. */
  pulse(key: ResourceKey): void {
    const button = this.readouts.get(key)?.button;
    if (!button) return;
    button.classList.remove("hud__resource-button--pulse");
    // Restart the animation when two land close together.
    void button.offsetWidth;
    button.classList.add("hud__resource-button--pulse");
    window.setTimeout(() => button.classList.remove("hud__resource-button--pulse"), 400);
  }

  /** Shows every readout's whole amount at once: nothing is flying any more. */
  releaseHeld(): void {
    for (const readout of this.readouts.values()) {
      readout.expecting = 0;
      if (readout.held === 0 && !readout.count) continue;
      readout.held = 0;
      readout.count = null;
      readout.shown = null;
      this.render(readout);
    }
  }

  /** What a readout is showing right now, counting included; undefined before the first. */
  shownOf(key: ResourceKey): number | undefined {
    const readout = this.readouts.get(key);
    return readout ? (readout.shown ?? this.target(readout)) : undefined;
  }

  /**
   * The achievements screen behind the Account menu (issue #204), for the
   * pop-up's View and the map's read-only lists; null without the menu.
   */
  get achievements(): AchievementsDoor | null {
    return this.achievementsDoor;
  }

  /** The Friends screen behind the Account menu (#370); null without the menu. */
  get friends(): FriendsDoor | null {
    return this.friendsDoor;
  }

  /** The level the bar is showing at (`HudFit`). */
  get fitLevel(): HudFit {
    return this.fitted;
  }

  /**
   * Picks the fullest {@link HudFit} level at which the readouts fit, by
   * trying each in turn. A bar that is not on the page measures zero wide
   * and takes the fullest.
   */
  fit(): void {
    if (!this.built) return;
    // The corner on a phone lays the readouts in a grid of four, which never
    // overflows and so cannot be measured: short amounts, as the mock-up has.
    // So does the map's bar on a phone, a square of four (maproom.css): a list
    // laid out by the bar's grid (`display: contents`) has no width of its own.
    // The name comes back first: it gives way only while the readouts need it.
    this.element.classList.remove(NAMELESS_CLASS);
    if (
      (this.corner && window.matchMedia?.(PHONE_QUERY).matches) ||
      (this.corner && window.matchMedia?.(TABLET_ROWS_QUERY).matches) ||
      (this.element.isConnected && getComputedStyle(this.list).display === "contents")
    ) {
      this.applyFit(HudFit.COMPACT);
      return;
    }
    const fits = (): boolean => this.list.scrollWidth <= this.list.clientWidth + 1;
    for (const level of FIT_ORDER) {
      this.applyFit(level);
      if (fits()) return;
    }
    // Still too wide at the shortest level (a phone on its side with the
    // Glimmers shown, a long name): the account pill shows its critter and
    // level badge alone, so the bar's end is not cut off (owner, 9 Dec 2026).
    if (this.corner) this.element.classList.add(NAMELESS_CLASS);
  }

  /**
   * The player's own yard, while one is open: its `YardStore`, the scene's
   * hooks and its notice dock (`YardStore.ts`, "Hooks for the UI work
   * packages"). Null on any other screen and on a foreign yard. It gives the
   * bar its caps and the Workers control.
   */
  get yard(): YardUiBinding | null {
    return this.yardBinding;
  }

  /**
   * Hands the HUD the own yard's binding, or takes it away with null.
   *
   * The amounts still come through {@link setResources}, which the scene
   * calls on every store change; the HUD's own subscription reads what only
   * the store has — caps, workers, the `completed` list — after it.
   */
  bindYard(binding: YardUiBinding | null): void {
    if (!binding) this.releaseHeld();
    this.unsubscribeYard?.();
    this.unsubscribeYard = null;
    this.showYardFacts(binding);
    this.yardBinding = binding;
    if (binding) {
      this.unsubscribeYard = binding.store.subscribe((change) => this.onYardChange(change));
    }
    this.syncYard();
  }

  /**
   * The strip and the outpost bonus of an own yard, or neither with null. An
   * event yard, which has no binding, shows these two alone.
   */
  showYardFacts(yard: Pick<YardUiBinding, "store" | "modal"> | null): void {
    this.status?.destroy();
    this.status = null;
    this.outpostBonus?.destroy();
    this.outpostBonus = null;
    if (!yard || !this.corner) return;
    this.status = new HudStatus(yard);
    this.element.append(this.status.element);
    const bonus = outpostBonusModel(yard.store.yard);
    if (!bonus) return;
    this.outpostBonus = new OutpostBonus(bonus);
    this.element.append(this.outpostBonus.element);
  }

  /** The amount a readout is showing, or undefined before the first. */
  amountOf(key: ResourceKey): number | undefined {
    return this.readouts.get(key)?.amount;
  }

  /** Marks one scene button as the current screen. */
  setActiveScene(id: string): void {
    for (const [sceneId, button] of this.sceneButtons) {
      button.setAttribute("aria-current", String(sceneId === id));
    }
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    this.fit();
    return this;
  }

  /**
   * Opens Settings at `place` (its tab, scroll and changed row), as it was when
   * its own reload fired (`app/settingsReopen.ts`); false without the account menu.
   */
  reopenSettings(place: SettingsPlace): boolean {
    if (!this.accountMenu || this.accountDisabled) return false;
    this.accountMenu.openSettings(place);
    return true;
  }

  /** Opens Settings, as the account menu's Settings does (the new HUD's own Settings button). */
  openSettings(): void {
    if (!this.accountDisabled) this.accountMenu?.openSettings();
  }

  destroy(): void {
    this.bindYard(null);
    if (this.frame) window.cancelAnimationFrame(this.frame);
    this.frame = 0;
    window.removeEventListener("resize", this.onResize);
    this.unwatchLock();
    this.unwatchPhoto();
    this.unwatchCoins();
    this.hideExact();
    this.accountMenu?.destroy();
    this.accountMenu = null;
    this.achievementsDoor?.destroy();
    this.achievementsDoor = null;
    this.friendsDoor?.destroy();
    this.friendsDoor = null;
    for (const float of this.floats) float.remove();
    this.floats.clear();
    this.element.remove();
  }

  /** Sets one readout's amount; returns the change to float, if there is one. */
  private setAmount(key: ResourceKey, amount: number | undefined): [Readout, number] | null {
    if (amount === undefined) return null;
    const readout = this.readouts.get(key);
    if (!readout) return null;
    const before = readout.amount;
    readout.amount = amount;
    if (readout.count) readout.count.to = this.target(readout) ?? readout.count.to;
    this.render(readout);
    this.label(readout);
    if (this.bubbleFor === key) this.fillExact(readout);
    if (before === undefined || Math.floor(before) === Math.floor(amount)) return null;
    const change = Math.floor(amount) - Math.floor(before);
    // A bank in flight floats its own amount when its first ball lands.
    return change > 0 && readout.expecting > 0 ? null : [readout, change];
  }

  /** The readout's visible amount, cap and fill bar, spelled for the current fit. */
  private render(readout: Readout): void {
    if (readout.lockMark) {
      const locked = this.locked;
      readout.lockMark.toggleAttribute("hidden", !locked);
      readout.value.hidden = locked;
      readout.button.classList.toggle("hud__resource-button--locked", locked);
    }
    const shown = readout.shown ?? this.target(readout);
    if (shown === undefined) return;
    const state = capState(shown, readout.cap);
    const full = state?.full === true;
    // The corner draws the cap as the fill bar alone, the figure kept for the
    // tooltip and the tap bubble, until the silo is full: then "15M/15M". A
    // phone's quarter-width cell has no room for "23.1M/23.1M", so there the
    // short amount and the full mark say it. Amounts and rates are short past
    // 99,999 at every level (`formatBarAmount`).
    // In place (`setText`): the readouts change every few seconds, and a new text node restyles the page.
    setText(
      readout.value,
      this.fitted !== HudFit.COMPACT && this.corner && full && readout.cap !== undefined
        ? fullText(shown, readout.cap)
        : formatBarAmount(shown),
    );
    const showCap =
      !this.corner &&
      readout.cap !== undefined &&
      (this.fitted === HudFit.FULL || this.fitted === HudFit.NO_BRAND);
    setText(readout.capText, showCap ? ` / ${formatBarAmount(readout.cap)}` : "");
    readout.bar.hidden = state === null;
    readout.fill.style.width = state === null ? "" : `${+(state.fraction * 100).toFixed(2)}%`;
    readout.button.classList.toggle("hud__resource-button--full", full);
    readout.fullMark.hidden = !full;
    readout.rate.hidden = readout.perHour === undefined;
    if (readout.perHour !== undefined) {
      setText(readout.rate, formatRate(readout.perHour));
      // Still made, but lost while the silo is full: dimmed, the pile marked full.
      readout.rate.classList.toggle("hud__rate--full", full);
    }
  }

  /** The amount a readout counts toward: the pool less what is still flying. */
  private target(readout: Readout): number | undefined {
    return readout.amount === undefined ? undefined : Math.max(0, readout.amount - readout.held);
  }

  /** Starts a readout counting from `from`, what it shows, to its target over `ms`. */
  private countTo(readout: Readout, from: number, ms: number): void {
    const to = this.target(readout);
    if (to === undefined || from === to) return;
    readout.count = { from, to, start: performance.now(), ms: Math.max(1, ms) };
    readout.shown = from;
    if (!this.frame) this.frame = window.requestAnimationFrame(this.step);
  }

  private readonly step = (now: number): void => {
    this.frame = 0;
    let counting = false;
    let finished = false;
    for (const readout of this.readouts.values()) {
      const count = readout.count;
      if (!count) continue;
      const progress = (now - count.start) / count.ms;
      if (progress >= 1) {
        readout.count = null;
        readout.shown = null;
        finished = true;
      } else {
        readout.shown = Math.round(count.from + (count.to - count.from) * Math.max(0, progress));
        counting = true;
      }
      this.render(readout);
    }
    if (counting) this.frame = window.requestAnimationFrame(this.step);
    // A longer number may no longer fit; measured once a count settles, not every frame.
    if (finished) this.fit();
  };

  /** Takes a readout's change float off the page. */
  private dropFloat(key: string): void {
    for (const float of this.floats) {
      if (float.dataset["resource"] !== key) continue;
      float.remove();
      this.floats.delete(float);
    }
  }

  /* ── The own yard: caps and workers ─────────────────────────────────── */

  /**
   * What the catch-up finished raises no toast here: the server keeps it in
   * the player's notification list behind the yard's bell (#257).
   */
  private onYardChange(change: YardChange): void {
    if (change.reason === YardChangeReason.AWAY) return;
    if (change.reason !== YardChangeReason.PENDING) this.syncYard();
    else if (this.offers && this.bubbleFor) {
      const readout = this.readouts.get(this.bubbleFor);
      if (readout) this.fillExact(readout);
    }
  }

  /** Reads the caps and the workers from the bound store, or clears them. */
  private syncYard(): void {
    const store = this.yardBinding?.store ?? null;
    const caps: ResourceCaps | null = store?.caps ?? null;
    // An outpost's save has the outpost's harvesters, which pay by the
    // outposts' own rule, and not the main yard's: the rate is the main yard's.
    // The Inferno yard's are its own, at the Inferno's rates (WP 1.19).
    const rates =
      store?.kind === "main" || store?.kind === "inferno"
        ? incomePerHour(store.save, store.now(), store.kind)
        : null;
    this.fullNote = store?.kind === "inferno" ? INFERNO_FULL_NOTE : FULL_NOTE;
    for (const key of RESOURCE_KEYS) {
      const readout = this.readouts.get(key);
      if (!readout) continue;
      // Bone, Coal, Sulfur and Magma while the Inferno yard is bound (WP 1.19).
      const icon = readout.button.querySelector<HTMLElement>(".res-icon");
      if (icon) restyleIcon(icon, key);
      readout.cap = caps?.[key];
      readout.perHour = rates?.[key];
      this.render(readout);
      this.label(readout);
      if (this.bubbleFor === key) this.fillExact(readout);
    }
    const shiny = this.readouts.get("shiny");
    if (shiny) this.label(shiny);
    // The Inferno yard's own level in the Inferno (beta 10), else the player's.
    const level = store?.yardLevel ?? null;
    const points = store?.yardPoints ?? null;
    this.accountMenu?.setLevel(
      level,
      level !== null && points !== null ? levelProgress(level, points) : null,
      store?.kind === "inferno",
    );

    this.workers.hidden = store === null;
    if (store) {
      const { total, busy } = store.workers;
      const free = Math.max(0, total - busy);
      const text = workersText(free, total);
      this.workersValue.textContent = text.value;
      this.workersButton.title = text.label;
      this.workersButton.setAttribute("aria-label", text.label);
      this.workersButton.setAttribute("aria-disabled", String(free >= total));
    }
    this.fit();
  }

  /** The Workers control's click: the building of the job that ends soonest. */
  private goToNextJob(): void {
    const binding = this.yardBinding;
    if (!binding) return;
    const job = nextWorkerJob(binding.store.jobs());
    if (job?.buildingId != null) binding.scene.selectBuilding(job.buildingId);
  }

  private applyFit(level: HudFit): void {
    if (this.fitted === level) return;
    this.fitted = level;
    this.element.dataset["fit"] = level;
    for (const readout of this.readouts.values()) this.render(readout);
    // The icon says "workers" once the bar is short of room.
    this.workersName.hidden = this.corner || level !== HudFit.FULL;
  }

  private readonly onResize = (): void => this.fit();

  private label(readout: Readout): void {
    if (readout.lockMark && this.locked) {
      readout.button.title = SHINY_LOCK_TEXT;
      readout.button.setAttribute("aria-label", SHINY_LOCK_TEXT);
      return;
    }
    const text = exactLabel(readout.key, readout.amount, readout.cap);
    if (readout.key === "shiny" && this.shopOpener()) {
      readout.button.title = `${text}\nOpen the Shop`;
      readout.button.setAttribute("aria-label", `${text}. Open the Shop`);
      return;
    }
    const full = capState(readout.amount, readout.cap)?.full === true;
    const notes = [
      ...(readout.perHour === undefined ? [] : [rateNote(readout.perHour)]),
      ...(full ? [this.fullNote] : []),
    ];
    readout.button.title = [text, ...notes].join("\n");
    // The notes end in a full stop already: "Bone: 1 of 2. Making 720 an hour. Full: ..."
    readout.button.setAttribute("aria-label", notes.length ? [`${text}.`, ...notes].join(" ") : text);
  }

  /** The event coin readout: a chip like Shiny's, the coin and the balance. */
  private coinReadout(): { item: HTMLElement; button: HTMLButtonElement } {
    const item = document.createElement("li");
    item.className = "hud__resource hud__resource--coins";
    item.hidden = true;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hud__resource-button hud__coins-button";
    button.disabled = this.spendingDisabled;
    button.addEventListener("click", () => {
      this.hideExact();
      this.yardBinding?.scene.openDecorations?.();
    });
    item.append(button);
    return { item, button };
  }

  /**
   * Draws the coin balance, or hides the readout while none is known, and
   * floats `delta` beside it as a resource's change floats: claims, check-ins
   * and gifts raise no toast any more (owner, 13 Nov 2026), the bar shows them.
   */
  private renderCoins(delta = 0): void {
    const balance = coinBalance();
    const { item, button } = this.coins;
    const wasHidden = item.hidden;
    item.hidden = balance === null || !this.showCoins;
    if (balance !== null) {
      const amount = coinAmount(balance, { size: 24, decorative: true });
      amount.querySelector(".icon-amount__value")?.classList.add("hud__resource-value");
      button.replaceChildren(amount);
      const words = `Glimmers: ${formatAmount(balance)}. Earned in big events, spent on decorations.`;
      button.title = words;
      button.setAttribute("aria-label", `${coinWords(balance)}. Earned in big events, spent on decorations.`);
    }
    const float = delta !== 0 && !item.hidden;
    // Refit before floating, so the float starts where the number now is.
    if ((float || wasHidden !== item.hidden) && this.element.isConnected) this.fit();
    const value = button.querySelector(".hud__resource-value");
    if (float && value) this.float(COINS_FLOAT, value, delta);
  }

  /** The own yard's Shop door, or null where there is no Shop (the map, an attack, a visit). */
  private shopOpener(): (() => void) | null {
    const scene = this.yardBinding?.scene;
    return scene?.openShop ? () => scene.openShop?.() : null;
  }

  /**
   * The difference, drifting away from the readout and fading. It is fixed on
   * the page rather than inside the bar: the list scrolls sideways on a narrow
   * screen and would clip it, and on the attack screen the strip under the bar
   * would cover it. The stylesheet does the motion and turns it into a plain
   * fade under `prefers-reduced-motion`.
   */
  private float(key: string, value: Element, delta: number): void {
    if (this.readoutsHidden) return;
    this.dropFloat(key);
    const float = document.createElement("span");
    float.className = `hud__delta hud__delta--${delta < 0 ? "down" : "up"}`;
    float.dataset["resource"] = key;
    float.setAttribute("aria-hidden", "true");
    float.textContent = formatDelta(delta);
    const box = value.getBoundingClientRect();
    float.style.left = `${Math.round(box.left)}px`;
    float.style.top = `${Math.round(box.bottom + 2)}px`;
    document.body.append(float);
    this.floats.add(float);
    const remove = (): void => {
      float.remove();
      this.floats.delete(float);
    };
    float.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, FLOAT_LIFETIME_MS);
  }

  /**
   * Shiny Lock turned on or off. On: the padlock replaces the number (the
   * server sends 0 while locked). Off: the number comes back, and on the own
   * yard the store asks for the real balance at once, without a "+1,519" float.
   */
  private applyShinyLock(on: boolean): void {
    const was = this.locked;
    this.locked = on;
    // Shiny Lock hides a tapped resource's offers too.
    if (on && this.offers) this.hideExact();
    const readout = this.readouts.get("shiny");
    if (!readout) return;
    if (was && !on) {
      readout.amount = undefined;
      readout.shown = null;
      readout.count = null;
      readout.value.textContent = "—";
      void this.yardBinding?.store.refresh();
    }
    this.render(readout);
    this.label(readout);
    if (this.bubbleFor === "shiny") this.fillExact(readout);
    this.fit();
  }

  /* ── The exact amount on a tap ─────────────────────────────────────── */

  private toggleExact(key: ResourceKey): void {
    if (this.bubbleFor === key) {
      this.hideExact();
      return;
    }
    const readout = this.readouts.get(key);
    if (!readout) return;
    this.hideExact();
    const bubble = document.createElement("div");
    bubble.className = "popover hud__exact";
    bubble.setAttribute("role", "status");
    this.bubble = bubble;
    this.bubbleFor = key;
    readout.button.setAttribute("aria-expanded", "true");
    this.fillExact(readout);
    document.body.append(bubble);
    this.placeExact(readout, bubble);
    document.addEventListener("pointerdown", this.onDocumentDown, true);
    document.addEventListener("keydown", this.onKey, true);
    // A bubble with offers to buy stays until the player closes it.
    if (!this.offers) this.bubbleTimer = window.setTimeout(() => this.hideExact(), EXACT_LIFETIME_MS);
  }

  private fillExact(readout: Readout): void {
    if (!this.bubble) return;
    if (readout.lockMark && this.locked) {
      const note = document.createElement("p");
      note.className = "hud__exact-note hud__exact-lock";
      note.append(lockArt(18, "hud__lock-mark"), SHINY_LOCK_TEXT);
      this.dropOffers();
      this.bubble.replaceChildren(note);
      return;
    }
    const { amount, cap } = readout;
    const text =
      amount === undefined
        ? "Not known yet"
        : cap === undefined
          ? formatExact(amount)
          : `${formatExact(amount)} / ${formatExact(cap)}`;
    const info: HTMLElement[] = [resourceAmount(readout.key, text, { className: "hud__exact-amount" })];
    if (readout.perHour !== undefined) {
      const note = document.createElement("p");
      note.className = "hud__exact-note hud__exact-rate";
      note.textContent = rateNote(readout.perHour);
      info.push(note);
    }
    if (capState(amount, cap)?.full) {
      const note = document.createElement("p");
      note.className = "hud__exact-note";
      note.textContent = this.fullNote;
      info.push(note);
    }
    // The offers' row stays in place (never detached), so an armed button keeps its focus.
    const row = this.offers?.row ?? null;
    for (const child of [...this.bubble.children]) if (child !== row) child.remove();
    this.bubble.prepend(...info);
    this.fillOffers(readout.key);
  }

  /** The own yard's offers for `key`, or null: another resource, a foreign yard, Shiny Lock. */
  private offerGroup(key: ResourceKey): PackGroup | null {
    const store = this.yardBinding?.store;
    // `resources` is missing only from a test's stand-in store.
    if (!store?.resources || this.locked || this.spendingDisabled || !(PACK_RESOURCES as readonly string[]).includes(key)) return null;
    return packGroupFor(store, key as PackResource);
  }

  /** Draws, updates or drops the bubble's three offers for `key`. */
  private fillOffers(key: ResourceKey): void {
    const bubble = this.bubble;
    const group = this.offerGroup(key);
    const store = this.yardBinding?.store;
    if (!bubble || !group || !store) {
      this.dropOffers();
      return;
    }
    const items = group.offers.map((offer) => offer.item).join(",");
    if (this.offers && this.offers.items !== items) this.dropOffers();
    if (!this.offers) {
      const row = document.createElement("div");
      row.className = "hud__offers";
      const buttons = new Map<string, ShinyButton>();
      const name = resourceName(key, group.inferno ? "inferno" : "surface");
      for (const offer of group.offers) {
        const button = new ShinyButton({
          label: PACK_LABELS[offer.size],
          what: name,
          spell: formatAmount,
          onSpend: () => void this.buyOffer(key, offer.item),
          className: "hud__offer",
        });
        button.element.dataset["item"] = offer.item;
        buttons.set(offer.item, button);
        row.append(button.element);
      }
      const note = document.createElement("p");
      note.className = "hud__exact-note hud__offers-note";
      note.hidden = true;
      row.append(note);
      this.offers = { items, row, buttons, note };
      bubble.append(row);
      bubble.setAttribute("role", "group");
      bubble.setAttribute("aria-label", name);
      // A bubble the player can buy from stays until they close it.
      window.clearTimeout(this.bubbleTimer);
      this.bubbleTimer = undefined;
    }
    for (const offer of group.offers) {
      const button = this.offers.buttons.get(offer.item);
      if (!button) continue;
      button.setPrice(offer.price);
      button.setNote(offer.amount > 0 ? [`+${formatCompact(offer.amount)}`] : null);
      button.setBlocked(offer.blocked);
      button.setBusy(store.isRunning(actionKey("buy", offer.item)));
    }
  }

  private dropOffers(): void {
    if (!this.offers) return;
    for (const button of this.offers.buttons.values()) button.destroy();
    this.offers.row.remove();
    this.offers = null;
    this.bubble?.setAttribute("role", "status");
    this.bubble?.removeAttribute("aria-label");
  }

  /** Buys one offer at the price on its button; the server refuses rather than charge more. */
  private async buyOffer(key: ResourceKey, item: string): Promise<void> {
    const store = this.yardBinding?.store;
    const offer = this.offerGroup(key)?.offers.find((one) => one.item === item);
    if (!store || !offer) return;
    if (this.offers) this.offers.note.hidden = true;
    const result = await store.buy(item, offer.price);
    if (!this.offers || this.bubbleFor !== key) return;
    const note = this.offers.note;
    note.hidden = result.ok;
    note.textContent = result.ok
      ? ""
      : result.refusal.reason === "network"
        ? "Could not reach the server. Try again."
        : result.refusal.message || "That did not work.";
  }

  private placeExact(readout: Readout, bubble: HTMLElement): void {
    const box = readout.button.getBoundingClientRect();
    const size = bubble.getBoundingClientRect();
    const maxLeft = Math.max(OFFSET_PX, window.innerWidth - size.width - OFFSET_PX);
    const left = Math.min(Math.max(OFFSET_PX, box.left + box.width / 2 - size.width / 2), maxLeft);
    // The map's bar on a phone lays its readouts in two rows (maproom.css,
    // the list `display: contents`): a top row's bubble hangs under the whole
    // bar rather than over the row below.
    const twoRows = !this.corner && getComputedStyle(this.list).display === "contents";
    const bar = twoRows ? this.element.getBoundingClientRect().bottom : 0;
    bubble.style.top = `${Math.round(Math.max(box.bottom, bar) + OFFSET_PX)}px`;
    bubble.style.left = `${Math.round(left)}px`;
  }

  private hideExact(): void {
    window.clearTimeout(this.bubbleTimer);
    this.bubbleTimer = undefined;
    this.dropOffers();
    this.bubble?.remove();
    this.bubble = null;
    if (this.bubbleFor) this.readouts.get(this.bubbleFor)?.button.removeAttribute("aria-expanded");
    this.bubbleFor = null;
    document.removeEventListener("pointerdown", this.onDocumentDown, true);
    document.removeEventListener("keydown", this.onKey, true);
  }

  private readonly onDocumentDown = (event: Event): void => {
    // A press on a readout is that readout's click to handle: closing here
    // first would make the click reopen the bubble it meant to close.
    if (event.target instanceof Node && this.list.contains(event.target)) return;
    // A press on one of the bubble's own offers.
    if (event.target instanceof Node && this.bubble?.contains(event.target)) return;
    this.hideExact();
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") this.hideExact();
  };
}
