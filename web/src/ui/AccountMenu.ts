/**
 * The HUD's Account control (issue #173): a button that opens a short menu
 * with who is signed in and an explicit Log out.
 *
 * "Account" used to be one of the screen tabs, and the screen it opened was
 * the sign-in form: nothing signed the player out, but the game vanished
 * behind an empty Email and Password, which reads as exactly that. Signing out
 * is now a thing the player asks for by name, and Account only shows who they
 * are.
 *
 * Built like the attack's phone menu (`AttackMenu`): it only reports that Log
 * out was picked, and a press elsewhere or Escape closes it.
 *
 * With an `avatar` (issue #175) the button wears the player's critter, and
 * Settings holds the picker (`ui/AvatarPicker.ts`). With a `userid`, Settings'
 * Account tab also holds the player's own profile (photo, bio, "Preview"):
 * the menu's "Profile" item moved there (owner, 13 Nov 2026).
 *
 * The yard's HUD (#171) shows it as a `pill`: the player's name beside their
 * critter in a ring, rather than the word "Account", and under the name the
 * player's level with a bar to the next (`setLevel`, #192; the one place the
 * level shows, owner 5 Nov 2026).
 *
 * With `onAchievements` (issue #204) the menu has an "Achievements" item,
 * the way into the achievements screen on every screen with the HUD.
 *
 * With `onFriends` (issue #370) it has a "Friends" item, the way into the
 * Friends screen, with the count of requests and gifts waiting
 * (`setFriendsCount`); while any wait, the button wears a small count too.
 *
 * With `onLeaderboard` it has a "Leaderboard" item, which opens the board of
 * every player by empire points (`ui/leaderboard/LeaderboardDialog.ts`).
 *
 * With `onWhatsNew` it has a "What's new" item, which opens the newest
 * release's cards again (`ui/events/WhatsNewDialog.ts`).
 *
 * With `onNews` it has a "News" item, which shows the owner's current
 * announcements again (`ui/announcements/AnnouncementDialog.ts`).
 *
 * With `onReportBug` it has a "Report a bug" item, which opens the bug report
 * form (`ui/bugReport/BugReportDialog.ts`). After it, always, "Support the
 * game" (the painted heart) opens the small Patreon / Ko-fi panel
 * (`ui/support/SupportPanel.ts`), and "Join the Discord" opens the community
 * invite in a new tab, or, with "Connect Discord" switched on, that window
 * (`ui/discord/DiscordLinkDialog.ts`).
 *
 * Player cards (beta 12, owner 18 Dec 2026): `setCard` puts the player's
 * banner behind the pill and the menu's top row, and their title (in its
 * rarity's colour) under the name; with a title the pill's "Level N" line
 * gives way to it and the level rides the critter. With `onCard` the top
 * row is the way into "Your card".
 *
 * Under the items sit the sound rows, Music and Sound effects, each a mute and
 * a volume slider (`ui/SoundSliders.ts`), saved with the player's yard
 * (`game/sound/soundSwitches.ts`).
 */

import { setText } from "@/ui/setText";
import type { OwnCard } from "@/api/ownPhoto";
import { cardBanner, cardTitleLine, pearlEdge } from "@/ui/card/playerCard";
import { plateFace } from "@/ui/card/plateFaces";
import { bannerArt } from "@/game/banners";
import { DISCORD_URL } from "@/config";
import { discordLink, onDiscordLink } from "@/game/discord/discordLink";
import { openDiscordLinkHere } from "@/ui/discord/DiscordLinkDialog";
import { avatarUrl, type AvatarId } from "@/game/avatars";
import { waitingText } from "@/game/friends/friendText";
import { guideTourAvailable, startGuideTour } from "@/game/guide/tour";
import { openAccountSettings } from "@/ui/AccountSettings";
import type { SettingsPlace } from "@/app/settingsReopen";
import type { LevelProgress } from "@/game/yard/experience";
import { AvatarPicker, type AccountAvatar } from "@/ui/AvatarPicker";
import { formatAmount, formatCompact } from "@/ui/format";
import { SoundSliders } from "@/ui/SoundSliders";
import { fullscreenAvailable, isFullscreen, toggleFullscreen } from "@/ui/fullscreen";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { openSupportPanel, SUPPORT_TEXT } from "@/ui/support/SupportPanel";
import "@/ui/friends/friends.css";
import "@/ui/card/hudChip.css";
import "@/ui/styles/guide-start.css";

export type { AccountAvatar } from "@/ui/AvatarPicker";

export interface AccountMenuOptions {
  /** The signed-in player's name; null or empty when the server sent none. */
  readonly name: string | null | undefined;
  readonly onSignOut: () => void;
  /** Inside an event with its own yards: no guided start, which belongs to the main yard. */
  readonly event?: boolean;
  /** Keep the profile badge visible when the scene has no account actions. */
  readonly disabled?: boolean;
  /** The avatar, and the picker in Settings; without it there is neither. */
  readonly avatar?: AccountAvatar;
  /**
   * "button" (default): a small button with the face and the word "Account".
   * "pill": the name and the face in a ring, the yard HUD's corner (#171).
   */
  readonly variant?: "button" | "pill";
  /** The signed-in player's id: Settings > Account then edits their profile (photo, bio). */
  readonly userid?: number;
  /** The "Achievements" item's action; without it there is no such item. */
  readonly onAchievements?: () => void;
  /** The "Friends" item's action; without it there is no such item. */
  readonly onFriends?: () => void;
  /** The "Leaderboard" item's action; without it there is no such item. */
  readonly onLeaderboard?: () => void;
  /** The "What's new" item's action; without it there is no such item. */
  readonly onWhatsNew?: () => void;
  /** The "News" item's action; without it there is no such item. */
  readonly onNews?: () => void;
  /** The "Report a bug" item's action; without it there is no such item. */
  readonly onReportBug?: () => void;
  /**
   * Opens "Your card" (beta 12 player cards): the menu's top row, the
   * player's own card, becomes a button. Without it the row is plain.
   */
  readonly onCard?: () => void;
}

/** What the menu's heading says: the name, or a plain stand-in without one. */
export const accountName = (name: string | null | undefined): string => name?.trim() || "Signed in";

/** "Level 12", the pill's line under the name. */
export const levelText = (level: number): string => `Level ${level}`;

/** The level's tooltip: "1,200 points. 2,300 more for level 4." */
export const xpTitle = (xp: LevelProgress): string =>
  xp.next === null
    ? `Level ${xp.level}, the top level. ${formatAmount(xp.points)} points.`
    : `Level ${xp.level}. ${formatAmount(xp.points)} points, ${formatAmount(Math.max(0, xp.next - xp.points))} more for level ${xp.level + 1}.`;

/** The pill's tooltip lead in the Inferno (beta 10): the level shown is the Inferno's own. */
export const INFERNO_LEVEL_NOTE = "Your Inferno's own level; your main yard has its own.";

/**
 * How full the pill's bar is drawn, in percent: never quite full short of the
 * next level, so a level a few points away does not look stuck at the top.
 */
export const barPercent = (xp: LevelProgress): number =>
  xp.next === null ? 100 : Math.min(97, Math.round(xp.fraction * 100));

/** The menu's line under the level: what is left to the next one. */
export const xpLeftText = (xp: LevelProgress): string =>
  xp.next === null
    ? "The top level"
    : `${formatCompact(Math.max(0, xp.next - xp.points))} points to level ${xp.level + 1}`;

/** The pill's bar to the next level; the fill's width is the fraction reached. */
const levelBar = (): { track: HTMLElement; fill: HTMLElement } => {
  const track = document.createElement("span");
  track.className = "account-menu__pill-bar";
  track.setAttribute("aria-hidden", "true");
  track.hidden = true;
  const fill = document.createElement("span");
  fill.className = "account-menu__pill-fill";
  track.append(fill);
  return { track, fill };
};

/** The menu items' icons, by the item's class (Support has its own heart). */
const MENU_ICONS: readonly (readonly [string, GameIconName])[] = [
  ["account-menu__friends", "friends"],
  ["account-menu__achievements", "goals"],
  ["account-menu__leaderboard", "empire"],
  ["account-menu__whats-new", "levelup"],
  ["account-menu__news", "mail"],
  ["account-menu__discord", "chat"],
  ["account-menu__report-bug", "report"],
  ["account-menu__settings", "tools"],
  ["account-menu__replay", "event"],
];

/** A sound row's tooltip after its save failed; the row is already back. */
export { SOUND_SAVE_FAILED } from "@/ui/SoundSliders";

export class AccountMenu {
  /** The button and the list, in one wrapper the list hangs from. */
  readonly element: HTMLElement;

  private readonly button: HTMLButtonElement;
  private readonly list: HTMLElement;
  /** Every picture of the current avatar: the button's and the heading's. */
  private readonly faces: HTMLImageElement[] = [];
  /** The pill's level line and bar; null on the plain button. */
  private readonly level: HTMLElement | null = null;
  private readonly levelBar: ReturnType<typeof levelBar> | null = null;
  /** The level on the critter, for the screens with no room for the line. */
  private readonly ringLevel: HTMLElement | null = null;
  /** The menu heading's points left to the next level. */
  private readonly whoNext: HTMLElement;
  /** The menu's top row (the own card) and the pill's title line; see {@link setCard}. */
  private readonly who: HTMLElement;
  private readonly whoTitle: HTMLElement;
  private readonly pillTitle: HTMLElement | null = null;
  /** Help's replay of the guided start; shown only while one is on offer. */
  private readonly replay: HTMLButtonElement;
  /** Enters or leaves fullscreen; hidden where the browser has none. */
  private readonly fullscreen: HTMLButtonElement;
  /** The Friends item's count and the button's; null without the item. */
  private readonly friendsCount: HTMLElement | null = null;
  private readonly buttonCount: HTMLElement | null = null;
  private friendsWaiting = 0;
  /** The sound switches' and the Discord item's subscriptions, let go on destroy. */
  private readonly stopSound: (() => void)[] = [];
  private readonly name: string;
  private current: AvatarId | null = null;
  /** The uploaded profile photo's address, shown over the critter; null for none. */
  private photo: string | null = null;
  /** The picker Settings shows; null without an avatar. */
  private readonly picker: AvatarPicker | null = null;
  /** Opens Settings (the menu's Settings item, or the reopen after its reload). */
  private readonly settingsOpener: (place?: SettingsPlace) => void;

  private readonly event: boolean;

  constructor(options: AccountMenuOptions) {
    this.event = options.event === true;
    this.element = document.createElement("div");
    this.element.className = "account-menu";

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "btn btn--ghost account-menu__button";
    this.name = accountName(options.name);
    const avatar = options.avatar;
    if (avatar) {
      this.current = avatar.current;
      this.picker = new AvatarPicker({
        current: avatar.current,
        picked: avatar.picked,
        onPick: async (id: AvatarId) => {
          await avatar.onPick(id);
          this.current = id;
          this.showFaces();
        },
      });
    }
    if (options.variant === "pill") {
      this.element.classList.add("account-menu--pill");
      const name = document.createElement("span");
      name.className = "account-menu__pill-text";
      const nameLine = document.createElement("span");
      nameLine.className = "account-menu__pill-name";
      nameLine.textContent = this.name;
      this.level = document.createElement("span");
      this.level.className = "account-menu__pill-level";
      this.level.hidden = true;
      this.levelBar = levelBar();
      this.pillTitle = document.createElement("span");
      this.pillTitle.className = "account-menu__pill-title";
      this.pillTitle.hidden = true;
      name.append(nameLine, this.pillTitle, this.level, this.levelBar.track);
      const ring = document.createElement("span");
      ring.className = "account-menu__ring";
      if (options.avatar) ring.append(this.face("account-menu__ring-face", "full"));
      else ring.textContent = accountName(options.name).charAt(0).toUpperCase();
      this.button.className = "account-menu__button account-menu__button--pill";
      this.ringLevel = document.createElement("span");
      this.ringLevel.className = "account-menu__ring-level";
      this.ringLevel.setAttribute("aria-hidden", "true");
      this.ringLevel.hidden = true;
      this.button.append(name, ring, this.ringLevel);
      this.button.setAttribute("aria-label", `Your account: ${accountName(options.name)}`);
      this.button.title = "Your account";
    } else {
      // The word in a span of its own: the map's bar on an upright phone keeps
      // it for screen readers only and shows the face (maproom.css).
      const word = document.createElement("span");
      word.className = "account-menu__word";
      word.textContent = "Account";
      this.button.append(word);
      if (options.avatar) this.button.prepend(this.face("account-menu__face", "small"));
    }
    this.button.setAttribute("aria-haspopup", "true");
    this.button.setAttribute("aria-expanded", "false");
    this.button.disabled = options.disabled === true;
    this.button.addEventListener("click", () => this.toggle(this.list.hidden));

    this.list = document.createElement("div");
    // `kit win-menu`: the junkyard kit's patchwork (kit-dialogs.css; window roll-out batch 6, owner 18 Dec 2026).
    this.list.className = "account-menu__list kit win-menu";
    this.list.setAttribute("role", "menu");
    this.list.setAttribute("aria-label", "Account");
    this.list.hidden = true;

    const onCard = options.onCard;
    const who = document.createElement(onCard ? "button" : "div");
    who.className = "account-menu__who";
    this.who = who;
    if (who instanceof HTMLButtonElement && onCard) {
      who.type = "button";
      who.classList.add("account-menu__who--card");
      who.setAttribute("role", "menuitem");
      who.setAttribute("aria-label", "Your card: change your title and banner");
      who.title = "Your card: change your title and banner";
      who.addEventListener("click", () => {
        this.toggle(false);
        onCard();
      });
      const key = document.createElement("span");
      key.className = "account-menu__who-key";
      key.setAttribute("aria-hidden", "true");
      key.append(gameIcon("tools", { size: 16, decorative: true }));
      who.append(key);
    }
    const whoText = document.createElement("div");
    whoText.className = "account-menu__who-text";
    const name = document.createElement("span");
    name.className = "account-menu__name";
    name.textContent = accountName(options.name);
    this.whoNext = document.createElement("span");
    this.whoNext.className = "account-menu__who-next";
    this.whoNext.hidden = true;
    this.whoTitle = document.createElement("span");
    this.whoTitle.className = "account-menu__who-title";
    this.whoTitle.hidden = true;
    whoText.append(name, this.whoTitle, this.whoNext);
    who.append(whoText);
    if (options.avatar) {
      who.classList.add("account-menu__who--avatar");
      who.prepend(this.face("account-menu__who-face", "full"));
    }

    // Three groups, each in two columns, so the whole menu fits a laptop
    // screen without scrolling: playing, news and the community, and tools.
    const group = (): HTMLElement => {
      const items = document.createElement("div");
      items.className = "account-menu__items";
      return items;
    };
    const play = group();
    const community = group();
    const tools = group();

    const signOut = document.createElement("button");
    signOut.type = "button";
    signOut.className = "btn btn--ghost account-menu__item";
    signOut.setAttribute("role", "menuitem");
    signOut.textContent = "Log out";
    signOut.addEventListener("click", () => {
      this.toggle(false);
      options.onSignOut();
    });

    this.list.append(who, play, community, tools);
    // Help: Bob's guided start again, as a tour with Next buttons (issue #227,
    // Q5). Offered only where it can run (the own yard, the guide not running).
    this.replay = document.createElement("button");
    this.replay.type = "button";
    // Not `account-menu__item`: Log out stays the menu's one item of that name.
    this.replay.className = "btn btn--ghost account-menu__help account-menu__replay";
    this.replay.title = "Replay the guided start";
    this.replay.setAttribute("aria-label", "Help: replay the guided start");
    this.replay.setAttribute("role", "menuitem");
    this.replay.textContent = "Guided start";
    this.replay.hidden = true;
    this.replay.addEventListener("click", () => {
      this.toggle(false);
      startGuideTour();
    });
    if (options.onFriends) {
      const onFriends = options.onFriends;
      // Not `account-menu__item` either, for the same reason as Help's.
      const friends = document.createElement("button");
      friends.type = "button";
      friends.className = "btn btn--ghost account-menu__help account-menu__friends";
      friends.setAttribute("role", "menuitem");
      const label = document.createElement("span");
      label.textContent = "Friends";
      this.friendsCount = document.createElement("span");
      this.friendsCount.className = "account-menu__count";
      this.friendsCount.hidden = true;
      friends.append(label, this.friendsCount);
      friends.addEventListener("click", () => {
        this.toggle(false);
        onFriends();
      });
      play.append(friends);
      // The same count on the button, so it shows with the menu shut.
      this.buttonCount = document.createElement("span");
      this.buttonCount.className = "account-menu__button-count";
      this.buttonCount.setAttribute("aria-hidden", "true");
      this.buttonCount.hidden = true;
      this.button.append(this.buttonCount);
    }
    if (options.onAchievements) {
      const onAchievements = options.onAchievements;
      // Not `account-menu__item` either, for the same reason as Help's.
      const achievements = document.createElement("button");
      achievements.type = "button";
      achievements.className = "btn btn--ghost account-menu__help account-menu__achievements";
      achievements.setAttribute("role", "menuitem");
      achievements.textContent = "Achievements";
      achievements.addEventListener("click", () => {
        this.toggle(false);
        onAchievements();
      });
      play.append(achievements);
    }
    if (options.onLeaderboard) {
      const onLeaderboard = options.onLeaderboard;
      // Not `account-menu__item` either, for the same reason as Help's.
      const leaderboard = document.createElement("button");
      leaderboard.type = "button";
      leaderboard.className = "btn btn--ghost account-menu__help account-menu__leaderboard";
      leaderboard.setAttribute("role", "menuitem");
      leaderboard.textContent = "Leaderboard";
      leaderboard.addEventListener("click", () => {
        this.toggle(false);
        onLeaderboard();
      });
      play.append(leaderboard);
    }
    if (options.onWhatsNew) {
      const onWhatsNew = options.onWhatsNew;
      // Not `account-menu__item` either, for the same reason as Help's.
      const whatsNew = document.createElement("button");
      whatsNew.type = "button";
      whatsNew.className = "btn btn--ghost account-menu__help account-menu__whats-new";
      whatsNew.setAttribute("role", "menuitem");
      whatsNew.textContent = "What's new";
      whatsNew.addEventListener("click", () => {
        this.toggle(false);
        onWhatsNew();
      });
      community.append(whatsNew);
    }
    if (options.onNews) {
      const onNews = options.onNews;
      // Not `account-menu__item` either, for the same reason as Help's.
      const news = document.createElement("button");
      news.type = "button";
      news.className = "btn btn--ghost account-menu__help account-menu__news";
      news.setAttribute("role", "menuitem");
      news.textContent = "News";
      news.addEventListener("click", () => {
        this.toggle(false);
        onNews();
      });
      community.append(news);
    }
    if (options.onReportBug) {
      const onReportBug = options.onReportBug;
      // Not `account-menu__item` either, for the same reason as Help's.
      const reportBug = document.createElement("button");
      reportBug.type = "button";
      reportBug.className = "btn btn--ghost account-menu__help account-menu__report-bug";
      reportBug.setAttribute("role", "menuitem");
      reportBug.textContent = "Report a bug";
      reportBug.addEventListener("click", () => {
        this.toggle(false);
        onReportBug();
      });
      tools.append(reportBug);
    }
    // Support the game (owner 24 Oct 2026): always here, on every screen with
    // the menu. Only opens the panel of links; it gives nothing in the game.
    const support = document.createElement("button");
    support.type = "button";
    support.className = "btn btn--ghost account-menu__help account-menu__support";
    support.setAttribute("role", "menuitem");
    support.append(
      gameIcon("support", { size: 24, decorative: true }),
      Object.assign(document.createElement("span"), { textContent: "Support" }),
    );
    support.title = SUPPORT_TEXT.title;
    support.setAttribute("aria-label", SUPPORT_TEXT.title);
    support.addEventListener("click", () => {
      this.toggle(false);
      const container = document.querySelector<HTMLElement>(".overlay__layer--modal") ?? document.body;
      openSupportPanel({ container });
    });
    community.append(support);
    // The community Discord, in a new tab; no referrer to the outside site.
    const discord = document.createElement("a");
    discord.className = "btn btn--ghost account-menu__help account-menu__discord";
    discord.setAttribute("role", "menuitem");
    discord.href = DISCORD_URL;
    discord.target = "_blank";
    discord.rel = "noopener noreferrer";
    // With "Connect Discord" on (owner, 27 Dec 2026) it opens that window instead.
    const discordWords = document.createElement("span");
    discord.append(discordWords);
    const drawDiscord = (): void => {
      const link = discordLink();
      // While there is something to earn it says so on a row of its own ("Discord +100 Shiny" was not clear: owner, 28 Dec 2026).
      const offer = link !== null && !link.linked && link.shiny > 0 ? link.shiny : 0;
      discordWords.textContent = link === null ? "Join the Discord" : link.linked ? "Your Discord" : "Connect Discord";
      discord.classList.toggle("account-menu__discord--offer", offer > 0);
      if (offer > 0) {
        const shiny = document.createElement("span");
        shiny.className = "account-menu__discord-shiny";
        shiny.textContent = ` +${offer} Shiny`;
        discordWords.append(shiny);
        discord.setAttribute("aria-label", `Connect Discord: ${offer} Shiny`);
        discord.title = `Connect Discord: ${offer} Shiny`;
      } else {
        discord.removeAttribute("aria-label");
        discord.removeAttribute("title");
      }
    };
    drawDiscord();
    this.stopSound.push(onDiscordLink(drawDiscord));
    discord.addEventListener("click", (event) => {
      this.toggle(false);
      if (!discordLink()) return;
      event.preventDefault();
      openDiscordLinkHere();
    });
    community.append(discord);
    // Settings (profile, username, Shiny Lock) and Fullscreen, the original's top-bar button.
    const userid = options.userid;
    const settings = document.createElement("button");
    settings.type = "button";
    settings.className = "btn btn--ghost account-menu__help account-menu__settings";
    settings.setAttribute("role", "menuitem");
    settings.textContent = "Settings";
    this.settingsOpener = (place) => {
      this.toggle(false);
      const container = document.querySelector<HTMLElement>(".overlay__layer--modal") ?? document.body;
      this.picker?.clearStatus();
      openAccountSettings({
        container,
        ...(this.picker && { avatarPicker: this.picker }),
        ...(userid !== undefined && { profile: { userid } }),
        ...(place && { place }),
      });
    };
    settings.addEventListener("click", () => this.openSettings());
    this.fullscreen = document.createElement("button");
    this.fullscreen.type = "button";
    this.fullscreen.className = "btn btn--ghost account-menu__help account-menu__fullscreen";
    this.fullscreen.setAttribute("role", "menuitem");
    this.fullscreen.hidden = !fullscreenAvailable();
    this.fullscreen.addEventListener("click", () => {
      this.toggle(false);
      void toggleFullscreen();
    });
    // Music and sound effects (beta.5), each a mute and a volume slider
    // (owner, 4 Nov 2026): saved with the yard, so they follow the account
    // (`game/sound/soundSwitches.ts`, `ui/SoundSliders.ts`).
    const sound = new SoundSliders("account-menu__sound");
    this.stopSound.push(() => sound.destroy());
    tools.prepend(settings, this.fullscreen);
    tools.append(this.replay);
    play.hidden = play.childElementCount === 0;
    this.list.append(sound.element, signOut);
    // Each item's small painted icon before its word (owner, 18 Dec 2026:
    // "replace text with graphic where possible"); the words stay, so the
    // menu still reads at a glance and to a screen reader.
    for (const [item, icon] of MENU_ICONS) {
      const node = this.list.querySelector<HTMLElement>(`.${item}`);
      if (node && !node.querySelector(".account-menu__icon")) {
        node.prepend(gameIcon(icon, { size: 24, decorative: true, className: "account-menu__icon" }));
      }
    }
    this.element.append(this.button, this.list);
    document.addEventListener("pointerdown", this.dismiss, true);
    document.addEventListener("keydown", this.dismiss, true);
  }

  /** Opens Settings, at `place` when it reopens after its own reload (`app/settingsReopen.ts`). */
  openSettings(place?: SettingsPlace): void {
    this.settingsOpener(place);
  }

  get open(): boolean {
    return !this.list.hidden;
  }

  /** The critter the menu shows as the player's; null without an avatar. */
  get avatar(): AvatarId | null {
    return this.current;
  }

  /**
   * The level on the pill, or none with null (a yard that has not sent it, or
   * no yard). `xp` adds the bar, the tooltip and the menu's points to the next
   * level; a server that sends no points leaves them out. In the Inferno
   * (`inferno`, beta 10) the pill shows the Inferno yard's own level, plain as
   * the owner chose; only its tooltip and spoken label say whose level it is.
   */
  setLevel(level: number | null, xp: LevelProgress | null = null, inferno = false): void {
    setText(this.whoNext, xp ? xpLeftText(xp) : "");
    this.whoNext.hidden = xp === null;
    if (!this.level || !this.levelBar || !this.ringLevel) return;
    const text = level === null ? "" : levelText(level);
    setText(this.ringLevel, level === null ? "" : String(level));
    this.ringLevel.hidden = level === null;
    setText(this.level, text);
    this.level.hidden = level === null;
    this.levelBar.track.hidden = xp === null;
    this.levelBar.fill.style.width = xp ? `${barPercent(xp)}%` : "0%";
    this.button.setAttribute(
      "aria-label",
      level === null ? `Your account: ${this.name}` : `Your account: ${this.name}, ${inferno ? "Inferno " : ""}${text}`,
    );
    const title = xp ? xpTitle(xp) : "Your account";
    this.button.title = inferno && xp ? `${INFERNO_LEVEL_NOTE} ${title}` : title;
  }

  /**
   * The player's own card: its banner behind the pill and the menu's top
   * row, its title under the name. Null (not read yet) shows neither.
   */
  setCard(card: OwnCard | null): void {
    for (const holder of [this.button, this.who]) {
      holder.querySelector(":scope > .account-menu__banner")?.remove();
      if (!card) continue;
      // The painting and a shade over its left, so the name stays easy to read.
      const banner = document.createElement("span");
      banner.className = "account-menu__banner";
      banner.setAttribute("aria-hidden", "true");
      const painting = cardBanner(card.banner, "account-menu__banner-image");
      // Where the subject is: the pill shows the part of the painting round it (hudChip.css).
      const [x, y] = plateFace(bannerArt(card.banner).id);
      painting.style.setProperty("--face-x", String(x));
      painting.style.setProperty("--face-y", String(y));
      banner.append(painting);
      holder.prepend(banner);
    }
    this.element.classList.toggle("account-menu--carded", card !== null);
    const title = card?.title ?? null;
    this.element.classList.toggle("account-menu--titled", title !== null);
    this.element.classList.toggle("account-menu--pearl", card !== null && pearlEdge(title, card.banner));
    for (const line of [this.pillTitle, this.whoTitle]) {
      if (!line) continue;
      line.replaceChildren(...(title ? [cardTitleLine(title, "account-menu__title")] : []));
      line.hidden = title === null;
    }
  }

  /** The requests and gifts waiting, on the Friends item and the button; none shows at 0. */
  setFriendsCount(count: number): void {
    const next = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
    if (!this.friendsCount || !this.buttonCount || next === this.friendsWaiting) return;
    this.friendsWaiting = next;
    for (const badge of [this.friendsCount, this.buttonCount]) {
      badge.textContent = next > 99 ? "99+" : String(next);
      badge.hidden = next === 0;
    }
    this.friendsCount.title = next > 0 ? waitingText(next) : "";
    this.button.dataset["friendsWaiting"] = String(next);
  }

  /** Focus back on the menu's button, for a screen it opened that has closed. */
  focus(): void {
    this.button.focus();
  }

  destroy(): void {
    document.removeEventListener("pointerdown", this.dismiss, true);
    document.removeEventListener("keydown", this.dismiss, true);
    for (const stop of this.stopSound) stop();
    this.element.remove();
  }

  /** A picture of the current avatar that follows it when it changes. */
  private face(className: string, size: "full" | "small"): HTMLImageElement {
    const picture = document.createElement("img");
    picture.className = className;
    picture.alt = "";
    picture.decoding = "async";
    picture.dataset["size"] = size;
    // A photo that will not load (taken down, or the connection dropped) shows the critter, never a broken picture.
    picture.addEventListener("error", () => {
      if (picture.classList.contains("is-photo")) this.showCritter(picture);
    });
    this.faces.push(picture);
    this.showFace(picture);
    return picture;
  }

  /**
   * The player's uploaded profile photo, shown in place of the critter; null
   * goes back to the critter. Only a menu with an avatar has faces to change.
   */
  setPhoto(url: string | null): void {
    if (url === this.photo) return;
    this.photo = url;
    this.showFaces();
  }

  /** Points every face at the photo, or else the current avatar. */
  private showFaces(): void {
    for (const picture of this.faces) this.showFace(picture);
  }

  private showFace(picture: HTMLImageElement): void {
    if (this.photo === null) {
      this.showCritter(picture);
      return;
    }
    picture.classList.add("is-photo");
    picture.src = this.photo;
  }

  private showCritter(picture: HTMLImageElement): void {
    picture.classList.remove("is-photo");
    if (this.current) picture.src = avatarUrl(this.current, picture.dataset["size"] === "small" ? "small" : "full");
  }

  private toggle(open: boolean): void {
    if (open) {
      this.replay.hidden = this.event || !guideTourAvailable();
      this.fullscreen.textContent = isFullscreen() ? "Exit fullscreen" : "Fullscreen";
    }
    this.list.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
  }

  /** A press anywhere else, or Escape, closes the list. */
  private readonly dismiss = (event: Event): void => {
    if (this.list.hidden) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      this.toggle(false);
      this.button.focus();
      return;
    }
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    this.toggle(false);
  };
}
