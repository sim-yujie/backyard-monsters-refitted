import type { Page } from "@playwright/test";
import {
  openAchievements,
  openSettings,
  openYourCard,
  openFullCard,
  openShowcaseProfile,
  openBaiterPreview,
  openBrukkargTalk,
  openBrukwarBoard,
  openBrukwarIntro,
  openBaseWindow,
  openBuildingWindow,
  openChampionAbilities,
  openChampionChamber,
  openChampionStory,
  openClearPick,
  openDamageWindow,
  openDominion,
  openFriendsScreen,
  openFriendsScreenWithCounts,
  openFrostAlert,
  openInfernoAlert,
  openPitAlert,
  openPitWindow,
  openPlannerDraft,
  openPopupPreview,
  openFrostReveal,
  openFrostmawDialogue,
  openGraphicsStopped,
  openLockerStory,
  openLongTitle,
  openMapFilter,
  openMoveTray,
  openRaidAlert,
  openRepeatResult,
  openAllianceMembers,
  openRepeatSheet,
  openShop,
  openSmartMove,
  openWaveIntro,
  openWastelandRoom,
  openWastelandViewBar,
  openYardCard,
  pressDock,
} from "./game";

import { openAttacks, openConversation, openEmojiPicker, openMessagesList } from "./messages";

/**
 * Every window the layout check opens on the own yard.
 *
 * `open` returns false when the window has no way in on this screen: a fail,
 * unless the window is `optional` (then the step is listed as skipped). A
 * window that opens but breaks a rule fails. `items` names the list's items
 * when a sandbox yard always has some (checked as the window opens, not on
 * every tab, since a tab may be empty);
 * windows that may be empty on a fresh account (Friends, Alerts,
 * Defences, Quests) only need something drawn, an empty-state line counts.
 */
export interface WindowCase {
  readonly id: string;
  readonly label: string;
  /** The window's own class on its `.panel`. */
  readonly panel: string;
  readonly items: string | null;
  /**
   * A window the sandbox yard may not offer (Events outside an event,
   * Alliance): no way in skips it. For every other window no way in fails.
   */
  readonly optional?: boolean;
  /** Why an optional window may have no way in, for the skipped list. */
  readonly why?: string;
  /** Click through the window's tabs and check each. */
  readonly tabs: boolean;
  /**
   * Its way out when that is not a button named "Close…" (Repeat attack's
   * Cancel), or null for none while it works (Repeat attack's bar).
   */
  readonly closeButton?: string | null;
  /** Every tab in sight at once, the row never sliding (measure.ts `allTabs`). */
  readonly allTabs?: boolean;
  /** Parts wholly in sight on every tab, without scrolling (measure.ts `inSight`). */
  readonly inSight?: string;
  /** Buttons drawn over the screen, not a window: only `inSight` is judged (measure.ts `hud`). */
  readonly hud?: boolean;
  /** The screens (profile ids) `inSight` is judged on; every screen when left out. */
  readonly inSightOn?: readonly string[];
  /** The window's own scroll box, when a bigger box scrolls inside it (measure.ts `listSelector`). */
  readonly list?: string;
  /** Its list's whole content can be reached: in sight, or it scrolls (measure.ts `listReachable`). */
  readonly listReachable?: boolean;
  readonly open: (page: Page) => Promise<boolean>;
}

const dock = (name: string) => (page: Page) => pressDock(page, name);

/** Where the Hatchery's Add shows as its window opens, without a scroll (`monster-hatchery`). */
const HATCH_ADD_IN_SIGHT = ["ipad-small-upright", "ipad-upright", "desktop", "desktop-large"] as const;

export const WINDOWS: readonly WindowCase[] = [
  {
    id: "build",
    label: "Build",
    panel: ".build-menu",
    items: ".build-tile",
    tabs: true,
    open: dock("build"),
  },
  {
    id: "goals",
    label: "Goals",
    panel: ".goals-panel",
    items: null,
    tabs: true,
    open: dock("goals"),
  },
  {
    id: "goals-discord",
    label: 'Goals with "Fan-Tastic" and its Connect Discord button',
    panel: ".goals-panel",
    items: ".goals-row",
    tabs: true,
    open: (page) => openPopupPreview(page, "__goalsDiscord", ".goals-panel"),
  },
  {
    // The Notice Board (beta 12): its button took the Events button's spot; on a phone it fills the screen.
    id: "notice-board",
    label: "Notice Board",
    panel: ".nb__board",
    items: ".nb-poster",
    tabs: true,
    list: ".nb__track",
    open: dock("board"),
  },
  {
    // A Notice Board poster opened big (beta 12): an event's whole card on its sheet, the picture beside or on top.
    id: "notice-board-big",
    optional: true,
    why: "no event is on to open big",
    label: "Notice Board big poster",
    panel: ".nb-big__frame",
    items: null,
    tabs: false,
    list: ".nb-big__sheet",
    open: async (page) => {
      if (!(await pressDock(page, "board"))) return false;
      await page.locator('.nb__tab[data-tab="events"]').click();
      // Not the weekend's View: it opens the Weekend pop-up (its own case, weekend-popup), not
      // the big view. On a weekend (Saturday and Sunday, UTC) the weekend poster comes before
      // the events, so its View came first and the case failed every weekend (19 Dec 2026).
      const view = page.locator('.nb-poster:not([data-poster="weekend"]) .nb-btn--view').first();
      if ((await view.count()) === 0) return false;
      await view.click();
      // A weekend event's View opens its own check-in card (win-weekend), not
      // the big poster: on a weekend with no other event there is no big
      // poster to check (19 Dec 2026, every branch's layout run failed on it).
      return page
        .locator(".nb-big__frame")
        .first()
        .waitFor({ state: "visible", timeout: 5000 })
        .then(
          () => true,
          () => false,
        );
    },
  },
  {
    // The Notice Board's Bugle (What's new) read big: its long story scrolls inside the sheet (owner, 15 Dec 2026).
    id: "notice-board-bugle",
    label: "Notice Board Bugle read big",
    panel: ".nb-big__frame",
    items: null,
    tabs: false,
    list: ".nb-big__sheet",
    listReachable: true,
    open: async (page) => {
      if (!(await pressDock(page, "board"))) return false;
      await page.locator('.nb__tab[data-tab="news"]').click();
      await page.locator('.nb-poster[data-poster="whats-new"] .nb-btn').click();
      return true;
    },
  },
  {
    id: "events",
    optional: true,
    why: "the Events page opens only with the Notice Board off (its tab has the events as posters)",
    label: "Events",
    panel: ".events-panel",
    items: null,
    tabs: true,
    // Beta 12: the Events page opens from the Notice Board's Events tab (its placeholder poster's button).
    open: async (page) => {
      if (!(await pressDock(page, "board"))) return false;
      await page.locator('.nb__tab[data-tab="events"]').click();
      const button = page.locator(".nb-poster button", { hasText: "Open the Events page" });
      if ((await button.count()) === 0) return false;
      await button.click();
      return true;
    },
  },
  {
    id: "wave-intro",
    optional: true,
    why: "no wave event is on",
    label: "Wave event arrival",
    panel: ".wave-intro",
    items: null,
    tabs: false,
    open: openWaveIntro,
  },
  {
    id: "defences",
    // Its dock button shows only on a Map Room 2 main yard or an outpost
    // (YardScene setAvailable, mapRoute.ts mapRoomFor); the sandbox yard
    // is not on Map Room 2 (the first run found no Defences button).
    optional: true,
    why: "the Defences button shows only on Map Room 2 yards",
    label: "Defences",
    panel: ".defences-screen",
    items: null,
    tabs: true,
    open: dock("defences"),
  },
  {
    id: "shop",
    label: "Shop",
    panel: ".shop-screen",
    items: ".shop-card",
    tabs: true,
    open: openShop,
  },
  // Messages (beta 13): a tab of the chat, in Mail's place; its list, a conversation, the emoji picker over it.
  {
    id: "messages",
    label: "Messages",
    panel: ".chat-box--open",
    items: ".messages__item",
    tabs: false,
    list: ".messages__plate",
    listReachable: true,
    inSight: '.chat-box__room[data-room="messages"]',
    open: openMessagesList,
  },
  {
    id: "conversation",
    label: "A conversation",
    panel: ".chat-box--open",
    items: ".messages__line",
    tabs: false,
    list: ".messages__plate",
    inSight: ".messages__back, .messages__more, .emoji-button",
    open: openConversation,
  },
  {
    id: "emoji-picker",
    label: "Emoji picker",
    panel: ".chat-box--open",
    items: ".emoji-picker__emoji",
    tabs: false,
    list: ".emoji-picker__body",
    inSight: ".emoji-picker__search, .emoji-picker__close, .emoji-button",
    open: openEmojiPicker,
  },
  {
    id: "attacks",
    label: "Attacks on you",
    panel: ".attacks-popup",
    items: ".attacks__row",
    tabs: false,
    open: (page) => openAttacks(page, dock("board")),
  },
  // The monster buildings' own windows (owner, 15 Dec 2026: the Monsters
  // button and its six-tab screen are gone): each building's job first,
  // Upgrade second (the building panel). The Locker's walks both plates
  // (Upgrade is the same card in every window), the picked monster's cost
  // and buttons in sight without scrolling (a phone on its side had them
  // below the fold, beta 9); the others are checked as they open, on their
  // job. The HCC's Hatch is the Hatchery's tab; the Cage's and Chamber's
  // windows are the champion cases below. Kept to these so the check stays
  // inside its 40 minutes. The Hatchery's Add is in sight as it opens on an
  // upright iPad (768x1024 had it under the monster grid, owner 16 Dec 2026)
  // and a desktop; a phone and a short screen scroll to it.
  ...(
    [
      ["monster-locker", "Monster Locker: Unlock", 8, false, true, ".locker-detail__action", null],
      ["monster-hatchery", "Hatchery: Hatch", 13, false, false, ".hatch-add__add", HATCH_ADD_IN_SIGHT],
      ["monster-housing", "Housing: Housing", 15, false, false, null, null],
      ["monster-juicer", "Monster Juicer: Juice", 9, true, false, null, null],
      ["monster-bunker", "Monster Bunker: Bunker", 22, true, false, null, null],
      ["monster-academy", "Monster Academy: Train", 26, true, false, null, null],
      ["monster-lab", "Monster Lab: Lab", 116, true, false, null, null],
    ] as const
  ).map(
    ([id, label, type, optional, tabs, inSight, inSightOn]): WindowCase => ({
      id,
      label,
      panel: ".building-window",
      items: null,
      tabs,
      allTabs: true,
      ...(optional ? { optional: true, why: `the yard has no ${label.split(":")[0]}` } : {}),
      ...(inSight ? { inSight } : {}),
      ...(inSightOn ? { inSightOn } : {}),
      open: (page) => openBuildingWindow(page, type),
    }),
  ),
  {
    // The Monster Locker's Story (owner, 22 Dec 2026, beta 13): the switch, the
    // longest of the unlocked monsters' stories and Hatch in sight without
    // scrolling at every size.
    id: "locker-story",
    label: "Monster Locker story",
    panel: ".building-window",
    items: ".locker-card",
    tabs: false,
    inSight: ".locker .champion__about-tabs, .locker .champion__story, .locker-detail__hatch",
    open: openLockerStory,
  },
  {
    // The Champion Cage window's Abilities view (Monster Madness crystals, 27
    // Nov 2026): four champion rows and Unlock, the first row's Unlock in sight.
    id: "champion-abilities",
    optional: true,
    why: "the yard has no Champion Cage",
    label: "Champion abilities",
    panel: ".building-window",
    items: ".crystal-row",
    tabs: false,
    inSight: ".crystal-abilities__held",
    open: openChampionAbilities,
  },
  {
    // The Champion Chamber's Freeze window (owner, 15 Dec 2026; the view of 30
    // Nov 2026): one sideways row of cards, the first card's Freeze or Thaw
    // (or the empty line) in sight at every size, a phone on its side too.
    id: "champion-chamber",
    optional: true,
    why: "the yard has no Champion Chamber",
    label: "Champion chamber",
    panel: ".building-window",
    items: null,
    tabs: false,
    inSight: ".chamber__empty .champion__note, .chamber-card:first-child .chamber-card__act",
    open: openChampionChamber,
  },
  {
    // The Champion Cage's Story (owner, 13 Dec 2026, beta 12): the cage
    // champion's switch and its whole story in sight without scrolling at
    // every size, a phone on its side too (Krallen's card further down has
    // its own switch, out of sight until the list scrolls: not judged).
    id: "champion-story",
    optional: true,
    why: "the yard has no Champion Cage, so no champion to tell of",
    label: "Champion story",
    panel: ".building-window",
    items: null,
    tabs: false,
    inSight: ".champion__header--hero .champion__about-tabs, .champion__header--hero .champion__story",
    open: openChampionStory,
  },
  {
    // The round Friends button opens this popup (FriendsWindow.ts) in the modal layer.
    id: "friends",
    label: "Friends",
    panel: ".friends-window",
    items: null,
    tabs: false,
    open: dock("friends"),
  },
  {
    // The full Friends screen with its tabs, behind the popup's "All friends".
    id: "friends-screen",
    label: "Friends screen",
    panel: ".friends-screen",
    items: null,
    tabs: true,
    open: openFriendsScreen,
  },
  {
    // The same with counts on Requests (4) and Gifts (24): every tab, Find
    // too, in sight on a computer or tablet (patch 11.4, Pixelses). Checked
    // as it opens; pressing a tab would load the real, empty counts.
    id: "friends-screen-counts",
    label: "Friends screen with counts",
    panel: ".friends-screen",
    items: null,
    tabs: false,
    allTabs: true,
    optional: true,
    why: "a phone layout keeps its own sheet",
    open: openFriendsScreenWithCounts,
  },
  {
    id: "achievements",
    label: "Achievements",
    panel: ".ach-screen",
    items: null,
    tabs: true,
    open: openAchievements,
  },
  {
    // Settings and each tab (5 Dec 2026: the living yard's Weather rows on Look and sound).
    // Its list is the tab's scroll box: Social's country list, further down, scrolls on its own.
    id: "settings",
    label: "Settings",
    panel: ".account-settings-popup",
    items: null,
    tabs: true,
    list: ".account-settings__scroll",
    open: openSettings,
  },
  {
    // Player cards (beta 12): "Your card" over Settings, the card and the
    // Titles | Banners | Showcase tabs on top (beside it on a short, wide screen),
    // only the list scrolls. A new account shows No title (always there), a few
    // locked titles and More; Banners the backyard; Showcase its empty places.
    id: "your-card",
    label: "Your card",
    panel: ".ycard-popup",
    items: ".title-picker__pick",
    tabs: true,
    open: openYourCard,
  },
  {
    // The same at its fullest (beta 13): thirty banners, every achievement
    // earned, a winner title, three medals and the longest names.
    id: "your-card-full",
    label: "Your card, full",
    panel: ".ycard-popup",
    items: ".title-picker__pick",
    tabs: true,
    open: openFullCard,
  },
  {
    // A player's profile with three pinned medals, as a visitor sees it.
    id: "profile-showcase",
    label: "Profile with a showcase",
    panel: ".profile-popup",
    items: ".sc-cell",
    tabs: false,
    open: openShowcaseProfile,
  },
  {
    id: "alliance",
    optional: true,
    label: "Alliance",
    panel: ".alliance-window",
    items: null,
    tabs: true,
    open: dock("alliance"),
  },
  {
    // The Members tab as the alliance's Leader (owner, 9 Dec 2026): the
    // Helped today and Outposts columns, the Sort by chips and 30 members.
    // A fresh sandbox account is in no alliance, so the build's preview
    // opens the real window with a fixed alliance. The chips and at least
    // one member row in sight at every size.
    id: "alliance-members-leader",
    label: "Alliance Members, as Leader",
    panel: ".alliance-window",
    items: ".alliance__item",
    tabs: false,
    inSight: ".alliance__views, .alliance__item:first-child .alliance__row",
    open: openAllianceMembers,
  },
  {
    // The Repeat attack's result (owner, 16 Nov 2026): the loot and the
    // take-over cost, with Take over, Watch and Close in sight at every size.
    // Opened from the build's preview with a conquered camp.
    id: "repeat-result",
    label: "Repeat attack result",
    panel: ".auto-attack--result",
    items: ".end-takeover__take",
    tabs: false,
    open: openRepeatResult,
  },
  {
    // Repeat attack's sheet, look A (owner, 20 Nov 2026), at its busiest:
    // eight kinds, two champions, eight moves. The camp, the army and at
    // least one whole move card in sight, Cancel and Move and attack under
    // them at every size. Opened from the build's preview.
    id: "repeat-moves",
    label: "Repeat attack, 8 moves",
    panel: ".auto-attack--prompt-moves",
    items: ".repeat-prompt__move",
    tabs: false,
    closeButton: ".auto-attack__cancel",
    open: (page) => openRepeatSheet(page, "moves8"),
  },
  {
    // Refused for short monsters: the army, then a row per shortage.
    id: "repeat-short",
    label: "Repeat attack, short monsters",
    panel: ".auto-attack--refused",
    items: ".repeat-prompt__short",
    tabs: false,
    closeButton: ".auto-attack__cancel",
    open: (page) => openRepeatSheet(page, "short-monsters"),
  },
  {
    // Refused for room in range: the army, then the room each yard has.
    id: "repeat-room",
    label: "Repeat attack, short housing",
    panel: ".auto-attack--refused",
    items: ".repeat-prompt__room-yard",
    tabs: false,
    closeButton: ".auto-attack__cancel",
    open: (page) => openRepeatSheet(page, "short-housing"),
  },
  {
    // Smart moving's "Bring saved army?" sheet (beta 9) at its busiest: eight
    // moves under the camp, Skip and Move & attack in sight at every size.
    id: "smart-move",
    label: "Smart moving, 8 moves",
    panel: ".smart-move",
    items: ".repeat-prompt__move",
    tabs: false,
    open: (page) => openSmartMove(page, "moves8"),
  },
  {
    // The Attack window with smart moving's "can't gather" note at its top:
    // the monsters still in sight under it, Cancel and Attack too.
    id: "smart-move-note",
    label: "Attack window, smart moving short",
    panel: ".attack-window",
    items: ".attack-window__tile",
    tabs: false,
    open: (page) => openSmartMove(page, "short-note"),
  },
  {
    // The Attack window leaving the shielded outposts out (desk card
    // pvp-war1) under smart moving's note, over the busiest army: both lines,
    // "Use them" and the monsters in sight, Cancel and Attack too.
    id: "attack-shields-kept",
    label: "Attack window, shielded outposts kept out",
    panel: ".attack-window",
    items: ".attack-window__tile",
    tabs: false,
    inSight: ".attack-window__use-shielded",
    open: (page) => openSmartMove(page, "shields-kept"),
  },
  {
    // The warning before flinging from shielded outposts (desk card
    // pvp-war1): six outposts, four rows and "+2 more", both buttons in sight.
    id: "shielded-warning",
    label: "Shielded outposts warning",
    panel: ".shielded-outposts-dialog",
    items: ".shielded-outposts-dialog__row",
    tabs: false,
    // On a phone on its side the rows scroll in their own box; both buttons stay in sight.
    inSight: ".shielded-outposts-dialog [data-use-shielded]",
    open: (page) => openSmartMove(page, "shielded-warning"),
  },
  {
    // Repeat attack's working window, the battlefield scene (owner, 28 Nov
    // 2026, look A), at its busiest: ten marchers in two ranks. Every
    // marcher, the camp, the army's size and the camp's name in sight.
    id: "repeat-bar",
    label: "Repeat attack, march (10 marchers)",
    panel: ".auto-attack--bar",
    items: ".repeat-bar__unit",
    tabs: false,
    closeButton: null,
    inSight: ".repeat-bar__unit, .repeat-bar__goal-pic, .repeat-bar__total, .repeat-bar__camp",
    open: (page) => openRepeatSheet(page, "working"),
  },
  {
    // A small army: a champion and one kind, one rank.
    id: "repeat-bar-small",
    label: "Repeat attack, march (2 marchers)",
    panel: ".auto-attack--bar",
    items: ".repeat-bar__unit",
    tabs: false,
    closeButton: null,
    inSight: ".repeat-bar__unit, .repeat-bar__goal-pic, .repeat-bar__total, .repeat-bar__camp",
    open: (page) => openRepeatSheet(page, "working2"),
  },
  {
    // More kinds than the block holds: nine marchers and a "+9".
    id: "repeat-bar-many",
    label: "Repeat attack, march (18 marchers)",
    panel: ".auto-attack--bar",
    items: ".repeat-bar__unit",
    tabs: false,
    closeButton: null,
    inSight: ".repeat-bar__unit, .repeat-bar__goal-pic, .repeat-bar__total, .repeat-bar__camp",
    open: (page) => openRepeatSheet(page, "working-many"),
  },
  {
    // Waiting in the server's battle line (patch 9.1) at its busiest: the
    // halted army dimmed under the badge with the hourglass and "#20".
    id: "repeat-queue",
    label: "Repeat attack, in the battle line",
    panel: ".auto-attack--bar",
    items: ".repeat-bar__wait",
    tabs: false,
    closeButton: null,
    inSight: ".repeat-bar__wait, .repeat-bar__total, .repeat-bar__camp",
    open: async (page) => {
      if (!(await openRepeatSheet(page, "queued"))) return false;
      await page.locator(".overlay__layer .repeat-bar--waiting").waitFor({ timeout: 10_000 });
      return true;
    },
  },
  {
    // The Baiter window's friend tabs (beta 9 #4, design A) at their busiest:
    // 17 people to invite, four open invites, three received, nine results.
    // Title, the four tabs and close in sight, a row of each list at every size.
    id: "baiter-friends",
    label: "Baiter friend tabs",
    panel: ".baiter-window",
    items: ".friends-row",
    tabs: true,
    open: (page) => openBaiterPreview(page, "invite"),
  },
  {
    // A friend's test army for their yard (beta 9 #4): Start test in reach.
    id: "baiter-friend-test",
    label: "Baiter, a friend's yard",
    panel: ".baiter-window",
    items: ".baiter__row",
    tabs: false,
    open: (page) => openBaiterPreview(page, "host"),
  },
  {
    // The world map's move tray (beta 9 #7) at its busiest: Bring to an
    // outpost from every yard, seven kinds, two at as many as fit, a stepper
    // open (− n/most + Max ✓). The chips, All, the room and Go in sight at
    // every size. Opened from the build's preview (no outposts in a sandbox).
    id: "move-tray",
    label: "Move monsters tray",
    panel: ".xfer-tray",
    items: ".xfer-chip",
    tabs: false,
    open: (page) => openMoveTray(page, "in"),
  },
  {
    // Move from the main yard to one outpost: Go names the target.
    id: "move-tray-out",
    label: "Move monsters tray, one target",
    panel: ".xfer-tray",
    items: ".xfer-chip",
    tabs: false,
    open: (page) => openMoveTray(page, "out"),
  },
  {
    // The wild monster alert (beta 10) at its busiest: Threat 14, 4 sides and
    // the clock, a champion card leading three monster cards, "+N more". It
    // has no close (the player must answer): Prepare defences is its way
    // out. The pills, the champion and both answers in sight at every size.
    id: "raid-alert",
    label: "Wild monster alert, threat 14 with a champion",
    panel: ".raid-alert",
    items: ".raid-alert__monster",
    tabs: false,
    closeButton: ".raid-alert__prepare",
    inSight: ".raid-alert__stats, .raid-alert__champion, .raid-alert__actions > .btn",
    open: openRaidAlert,
  },
  {
    // Frostmaw's frost raid (beta 10) as a mystery at its busiest: Krampus's
    // card and three monster cards as silhouettes, "+??? more". The pills,
    // the champion and both answers in sight at every size.
    id: "raid-alert-frost",
    label: "Frost raid alert, a mystery",
    panel: ".raid-alert--mystery",
    items: ".raid-alert__monster",
    tabs: false,
    closeButton: ".raid-alert__prepare",
    inSight: ".raid-alert__stats, .raid-alert__champion, .raid-alert__actions > .btn",
    open: openFrostAlert,
  },
  {
    // Moloch's raid on the Inferno yard (beta 11) at its busiest: the
    // Inferno title, Korath's card, three Inferno monster cards, 4 sides.
    // The pills, the champion and both answers in sight at every size.
    id: "raid-alert-inferno",
    label: "Moloch's Inferno raid alert",
    panel: ".raid-alert--inferno",
    items: ".raid-alert__monster",
    tabs: false,
    closeButton: ".raid-alert__prepare",
    inSight: ".raid-alert__stats, .raid-alert__champion, .raid-alert__actions > .btn",
    open: openInfernoAlert,
  },
  {
    // The Cinder Pit raid (beta 12): the Inferno alert with his title and the 90% rule.
    id: "raid-alert-pit",
    label: "The Cinder Pit raid alert",
    panel: ".raid-alert--inferno",
    items: ".raid-alert__monster",
    tabs: false,
    closeButton: ".raid-alert__prepare",
    inSight: ".raid-alert__rule, .raid-alert__actions > .btn",
    open: openPitAlert,
  },
  {
    // The Cinder Pit's floors (beta 12): the title and the next
    // floor's Attack in sight; only the floors scroll.
    id: "pit-window",
    label: "Cinder Pit",
    panel: ".pit-window",
    items: ".pit-floor",
    tabs: false,
    inSight: ".pit-floor__attack",
    open: openPitWindow,
  },
  {
    // "Call the repairman!" (owner, 9 Dec 2026) at a three-figure count: the
    // monster, both lines of words and both answers in sight at every size.
    // No close button, as Flash's: Repair now is its way out.
    id: "damage-window",
    label: "Call the repairman!, 137 damaged buildings",
    panel: ".damage-window",
    items: null,
    tabs: false,
    closeButton: ".damage-window__start",
    inSight: ".damage-window__picture, .damage-window__words, .damage-window .arm-all, .damage-window__actions > .btn",
    open: openDamageWindow,
  },
  // The pop-ups that open on their own (window roll-out batch 8, owner 18 Dec
  // 2026: every window in beta 12; the window sheet never had them), each at
  // its busiest from the build's preview (web/src/ui/popupPreviews.ts).
  {
    id: "level-up",
    label: "Level up!",
    panel: ".level-up",
    items: null,
    tabs: false,
    inSight: ".level-up__badge, .level-up .btn--primary",
    open: (page) => openPopupPreview(page, "__levelUp", ".level-up"),
  },
  {
    id: "whats-new",
    label: "What's new (the shipped release)",
    panel: ".whats-new-popup",
    items: ".whats-new__card",
    tabs: false,
    open: (page) => openPopupPreview(page, "__whatsNew", ".whats-new-popup"),
  },
  {
    // The account menu with "Connect Discord" on (owner, 28 Dec 2026).
    id: "account-menu-discord",
    label: "Account menu with Connect Discord",
    panel: ".account-menu__list:not([hidden])",
    items: null,
    list: ".account-menu__items",
    tabs: false,
    closeButton: null,
    open: (page) => openPopupPreview(page, "__discordMenu", ".account-menu__list:not([hidden])"),
  },
  {
    id: "discord-link",
    label: "Connect Discord, the offer",
    panel: ".discord-popup",
    items: null,
    tabs: false,
    inSight: ".discord-popup .panel__title, .discord-link__connect",
    open: (page) => openPopupPreview(page, "__discordLink", ".discord-popup"),
  },
  {
    id: "discord-refused",
    label: "Connect Discord, the longest refusal with both buttons",
    panel: ".discord-popup",
    items: null,
    tabs: false,
    inSight: ".discord-popup .panel__title, .discord-link__again, .discord-link__ok",
    open: (page) => openPopupPreview(page, "__discordRefused", ".discord-popup"),
  },
  {
    id: "discord-code-offer",
    label: "Connect Discord, back unconnected, with the code way",
    panel: ".discord-popup",
    items: null,
    tabs: false,
    inSight: ".discord-popup .panel__title, .discord-link__connect, .discord-link__code",
    open: (page) => openPopupPreview(page, "__discordCodeOffer", ".discord-popup"),
  },
  {
    id: "discord-code",
    label: "Connect Discord, the code",
    panel: ".discord-popup",
    items: null,
    tabs: false,
    inSight: ".discord-popup .panel__title, .code-way__code, .code-way__copy, .code-way__channel",
    open: (page) => openPopupPreview(page, "__discordCode", ".discord-popup"),
  },
  {
    id: "radio-code-offer",
    label: "Radio Tower, before connecting, with the code way",
    panel: ".radio-window",
    items: null,
    tabs: false,
    inSight: ".radio-window .panel__title, .radio-offer__connect, .radio-offer__code",
    open: (page) => openPopupPreview(page, "__radioCodeOffer", ".radio-window"),
  },
  {
    id: "radio-code",
    label: "Radio Tower, the code",
    panel: ".radio-window",
    items: null,
    tabs: false,
    inSight: ".radio-window .panel__title, .code-way__code, .code-way__copy, .code-way__channel",
    open: (page) => openPopupPreview(page, "__radioCode", ".radio-window"),
  },
  {
    id: "radio-tower",
    label: "Radio Tower, connected with quiet hours",
    panel: ".radio-window",
    items: ".radio-kind",
    tabs: false,
    inSight: ".radio-window .panel__title, .radio-main__label, .radio-main .notif-switch",
    open: (page) => openPopupPreview(page, "__radioTower", ".radio-window"),
  },
  {
    id: "radio-paused",
    label: "Radio Tower, paused, its longest words",
    panel: ".radio-window",
    items: ".radio-kind",
    tabs: false,
    inSight: ".radio-window .panel__title, .radio-main__label",
    open: (page) => openPopupPreview(page, "__radioPaused", ".radio-window"),
  },
  {
    id: "radio-off",
    label: "Radio Tower, switched off: the choices locked",
    panel: ".radio-window",
    items: ".radio-kind",
    tabs: false,
    inSight: ".radio-window .panel__title, .radio-main__label, .radio-main .notif-switch",
    open: (page) => openPopupPreview(page, "__radioOff", ".radio-window"),
  },
  {
    id: "radio-offer",
    label: "Radio Tower, before connecting Discord",
    panel: ".radio-window",
    items: null,
    tabs: false,
    inSight: ".radio-window .panel__title, .radio-offer__connect",
    open: (page) => openPopupPreview(page, "__radioOffer", ".radio-window"),
  },
  {
    // The Notice Board's Claim All, when storage is too full (beta 14): the three answers always in sight.
    id: "claim-all-ask",
    label: "Claim All question, four resources lost",
    panel: ".claim-all-ask",
    items: null,
    tabs: false,
    inSight: ".claim-all-ask .panel__title, .claim-all-ask__lost, .claim-all-ask__actions > .btn",
    open: (page) => openPopupPreview(page, "__claimAllAsk", ".claim-all-ask"),
  },
  {
    id: "gift-letter",
    label: "Christmas present's letter",
    panel: ".gift-letter",
    items: null,
    tabs: false,
    inSight: ".gift-letter .panel__title, .gift-letter__unwrap",
    open: (page) => openPopupPreview(page, "__giftLetter", ".gift-letter"),
  },
  {
    id: "trap-letter",
    label: "A trap's closing letter, yard not held",
    panel: ".trap-letter",
    items: null,
    tabs: false,
    inSight: ".trap-letter .panel__title, .trap-letter .raid-result__ok, .trap-letter .raid-result__repair",
    open: (page) => openPopupPreview(page, "__trapLetter", ".trap-letter"),
  },
  {
    id: "announcement",
    label: "Announcement with a picture and a gift, 1 of 2",
    panel: ".announcement-popup",
    items: null,
    tabs: false,
    open: (page) => openPopupPreview(page, "__announcement", ".announcement-popup"),
  },
  {
    id: "weekend-popup",
    label: "Weekend event, day 2 of 3 to check in",
    panel: ".weekend-popup",
    items: null,
    tabs: false,
    // The check-in in sight; OK may need a scroll on a phone on its side.
    inSight: ".weekend-checkin__days, .weekend-checkin__button",
    open: (page) => openPopupPreview(page, "__weekendPopup", ".weekend-popup"),
  },
  {
    id: "workers-busy",
    label: "All workers busy, both answers",
    panel: ".workers-busy",
    items: null,
    tabs: false,
    inSight: ".workers-busy__crew, .workers-busy__buttons > .btn",
    open: (page) => openPopupPreview(page, "__workersBusy", ".workers-busy"),
  },
  // The login tip (beta 13): picture, question and button in sight without a scroll, with a long
  // monster name and, for an upgrade, a long building name and its levels.
  {
    id: "login-tip",
    label: "Login tip: an empty Hatchery",
    panel: ".login-prompt",
    items: null,
    tabs: false,
    inSight: ".login-prompt__art, .login-prompt__ask, .login-prompt__go, .login-prompt__quiet",
    open: (page) => openPopupPreview(page, "__loginTip", ".login-prompt"),
  },
  {
    id: "login-tip-upgrade",
    label: "Login tip: a building to upgrade",
    panel: ".login-prompt",
    items: null,
    tabs: false,
    inSight: ".login-prompt__art, .login-prompt__ask, .login-prompt__levels, .login-prompt__go, .login-prompt__quiet",
    open: (page) => openPopupPreview(page, "__loginUpgrade", ".login-prompt"),
  },
  {
    id: "starter-kits",
    label: "Outpost Starter Kits, three kits",
    panel: ".kit-picker",
    items: ".starter-card",
    tabs: false,
    open: (page) => openPopupPreview(page, "__starterKits", ".kit-picker"),
  },
  {
    // The longest title on the narrowest pop-up (owner, 10 Dec 2026: "Why do
    // some of the titles clip on mobile?"): its words whole on the sign, a
    // size smaller or on two lines on a phone, never "Your worker found a j…".
    id: "long-title",
    label: "Golden mushroom, Halloween (a long title)",
    panel: ".mushroom-reward",
    items: null,
    tabs: false,
    open: openLongTitle,
  },
  {
    // Fame (beta 13): the four reasons, all in sight.
    id: "give-fame",
    label: "Give fame, the reasons",
    panel: ".fame-popup",
    items: ".fame-give__reason",
    tabs: false,
    inSight: ".fame-popup .panel__title, .fame-give__name, .fame-give__reason",
    open: (page) => openPopupPreview(page, "__giveFame", ".fame-popup"),
  },
  {
    // ...and its "are you sure", with Back and Give fame.
    id: "give-fame-sure",
    label: "Give fame, are you sure",
    panel: ".fame-popup",
    items: null,
    tabs: false,
    inSight: ".fame-popup .panel__title, .fame-give__plate, .fame-give__note, .fame-give__actions .btn",
    open: (page) => openPopupPreview(page, "__giveFameSure", ".fame-popup"),
  },
  {
    // Another player's profile at its busiest: the card and "Give fame" beside Report stay, the rest scrolls.
    id: "fame-profile",
    label: "Profile with Give fame",
    panel: ".profile-popup",
    items: null,
    tabs: false,
    inSight: ".profile-popup .panel__title, .profile-popup .pcard__fame, .profile__foot .btn",
    open: (page) => openPopupPreview(page, "__fameProfile", ".profile-popup .pcard"),
  },
  {
    // The Leaderboard's "Most helpful" tab: a full top 100 and the player's own row under it.
    id: "fame-board",
    label: "Leaderboard, Most helpful",
    panel: ".leaderboard-popup",
    items: ".leaderboard__row",
    tabs: false,
    allTabs: true,
    inSight: ".leaderboard-popup .panel__title, .leaderboard__tabs .tabs__tab",
    open: (page) => openPopupPreview(page, "__fameBoard", ".leaderboard-popup .leaderboard__row"),
  },
  {
    // Brukkarg War's leaderboard (beta 12): a full top 100 with long names
    // and the player's own row under it; the title and X stay, the list scrolls.
    id: "brukwar-board",
    label: "Brukkarg War leaderboard",
    panel: ".brukwar-board-popup",
    items: ".leaderboard__row",
    tabs: false,
    open: openBrukwarBoard,
  },
  {
    // Brukkarg War's arrival (beta 12, astra direction 1): Brukkarg's portrait,
    // two lines and "View event", all in sight without scrolling.
    id: "brukwar-intro",
    label: "Brukkarg War arrival",
    panel: ".bruk-intro",
    items: null,
    tabs: false,
    inSight: ".bruk-intro__portrait, .bruk-intro__line, .bruk-intro__view",
    open: openBrukwarIntro,
  },
  // Brukkarg's talk between his waves (owner, 24 Dec 2026): his longest line and answers, in both looks; the
  // lost harder wave's; and a lost normal wave's result with his line on it.
  ...(["modern", "classic"] as const).map((look) => ({
    id: `brukkarg-talk${look === "classic" ? "-classic" : ""}`,
    label: `Brukkarg after wave 15, two answers, ${look}`,
    panel: ".inferno-popup--brukkarg",
    items: null,
    tabs: false,
    inSight: ".inferno-says__portrait, .inferno-says__line, .inferno-says__note, .frostmaw-answer--trash, .frostmaw-answer--polite",
    open: (page: Page) => openBrukkargTalk(page, 15, "beaten", look),
  })),
  {
    id: "brukkarg-lost",
    label: "Brukkarg after a lost harder wave",
    panel: ".inferno-popup--brukkarg",
    items: null,
    tabs: false,
    inSight: ".inferno-says__portrait, .inferno-says__line, .inferno-says__note, .frostmaw-answer--trash, .frostmaw-answer--polite",
    open: (page) => openBrukkargTalk(page, 7, "lost", "modern"),
  },
  {
    id: "brukkarg-gloat",
    label: "Brukkarg's line on a lost wave's result",
    panel: ".wave-result",
    items: null,
    tabs: false,
    inSight: ".wave-result__gloat, .wave-result__left, .wave-result__next, .wave-result__later",
    open: (page) => openBrukkargTalk(page, 7, "gloat", "modern"),
  },
  {
    // A battle event clear's prize (beta 10, owner 30 Nov 2026): 2 waiting,
    // three cards (cannon 1's tier up, another cannon, a crystal), the
    // readout and Claim, all in sight at every size.
    id: "clear-pick",
    label: "Event clear prize, three cards",
    panel: ".clear-pick",
    items: ".clear-pick__tile",
    tabs: false,
    inSight: ".clear-pick__head, .clear-pick__tile, .clear-pick__later, .clear-pick__take",
    open: (page) => openClearPick(page, "pick"),
  },
  {
    // Two Black cannons: both cannon cards shown but off, the crystal to claim.
    id: "clear-pick-crystal",
    label: "Event clear prize, two Black cannons",
    panel: ".clear-pick",
    items: ".clear-pick__tile",
    tabs: false,
    inSight: ".clear-pick__tile, .clear-pick__later, .clear-pick__take",
    open: (page) => openClearPick(page, "crystal"),
  },
  {
    // Frostmaw revealed (beta 10): the Frost Shaman, his name, a lore line,
    // Krampus, and the button on to the results, all in sight.
    id: "frostmaw-reveal",
    label: "Frostmaw revealed",
    panel: ".frostmaw-reveal",
    items: null,
    tabs: false,
    // No X (neon r1): "See battle results" is its one way on.
    closeButton: ".frostmaw-reveal__ok",
    inSight: ".frostmaw-reveal__name, .frostmaw-reveal__champion, .frostmaw-reveal__ok",
    open: openFrostReveal,
  },
  {
    // Frostmaw's word after a Frozen Wasteland battle that cleared the whole map (owner, 12 Dec 2026),
    // in Moloch's Descent popup: his face, his longest line and his longest two answers (owner,
    // 13 Dec 2026: answers only after a clear; the trash talk with its warning sign, no hint line).
    id: "frostmaw-dialogue",
    label: "Frostmaw after a cleared Wasteland yard, two answers",
    panel: ".inferno-popup--frostmaw",
    items: null,
    tabs: false,
    inSight: ".frostmaw-face, .inferno-says__line, .frostmaw-answer--trash, .inferno-popup__answer-icon, .frostmaw-answer--polite",
    open: (page) => openFrostmawDialogue(page, "modern"),
  },
  {
    id: "frostmaw-dialogue-classic",
    label: "Frostmaw after a cleared Wasteland yard, two answers, Classic",
    panel: ".inferno-popup--frostmaw",
    items: null,
    tabs: false,
    inSight: ".frostmaw-face, .inferno-says__line, .frostmaw-answer--trash, .inferno-popup__answer-icon, .frostmaw-answer--polite",
    open: (page) => openFrostmawDialogue(page, "classic"),
  },
  {
    // After a lost battle (owner, Patch 11.4 review): his line and one OK, no answers.
    id: "frostmaw-dialogue-lost",
    label: "Frostmaw after a lost Wasteland battle, one OK",
    panel: ".inferno-popup--frostmaw",
    items: null,
    tabs: false,
    inSight: ".frostmaw-face, .inferno-says__line, .inferno-popup__actions .btn",
    open: (page) => openFrostmawDialogue(page, "modern", "yardLost"),
  },
  {
    // His line as an angry yard's battle starts (owner, 13 Dec 2026): the warning line in sight.
    id: "frostmaw-start-angry",
    label: "Frostmaw as an angry Wasteland battle starts",
    panel: ".inferno-popup--frostmaw",
    items: null,
    tabs: false,
    inSight: ".frostmaw-face, .inferno-says__line, .inferno-says__note, .inferno-popup__actions .btn",
    open: (page) => openFrostmawDialogue(page, "classic", "angryStart"),
  },
  {
    // The world map's "Your outpost" card (bug 73, 27 Nov 2026): a stray } in
    // another sheet dropped its width and height cap in the build, and it ran
    // off every screen under about 850 px tall. Every action in sight.
    id: "yard-card",
    label: "Your outpost card",
    panel: ".yard-card",
    items: ".yard-card__monster",
    tabs: false,
    inSight: ".yard-card__foot button",
    open: openYardCard,
  },
  {
    // The map's base window (owner, 1 Dec 2026), the side panel's successor,
    // at its busiest: a camp's refused Repeat plan (two champions, eight
    // kinds, four bombs, the fee short, five kinds short). Every plate and
    // the Bookmark tool in sight; the army scrolls on its own on a phone on
    // its side.
    id: "base-window",
    label: "Base window, a camp's Repeat plan",
    panel: ".base-window",
    items: ".yard-card__monster",
    tabs: false,
    inSight: ".base-window__foot button, .base-window__bookmark",
    open: (page) => openBaseWindow(page, "camp"),
  },
  {
    // A camp at 100% the player cannot afford to take over: Take over and
    // Attack greyed, the price tiles and the reason in sight.
    id: "base-window-destroyed",
    label: "Base window, a destroyed camp",
    panel: ".base-window",
    items: null,
    tabs: false,
    inSight: ".base-window__foot button, .base-window__cost",
    open: (page) => openBaseWindow(page, "destroyed"),
  },
  {
    // Another player's protected outpost: Attack, View yard and the social row.
    id: "base-window-player",
    label: "Base window, another player's outpost",
    panel: ".base-window",
    items: null,
    tabs: false,
    inSight: ".base-window__foot button",
    open: (page) => openBaseWindow(page, "player"),
  },
  {
    // The world map's filter panel (owner, 9 Dec 2026) at its busiest: idle only with eight
    // idle outposts to jump to, destroyed camps, two tribes and a count. Its head (title and
    // close) and its foot (the count and Clear all) in sight; the middle scrolls on a short screen.
    id: "map-filter",
    label: "Map filter panel",
    panel: ".mr2-filter",
    items: ".mr2-filter__switch, .mr2-filter__jump, .mr2-filter__chip",
    tabs: false,
    inSight: ".mr2-filter__title, .mr2-filter__next, .mr2-filter__clear",
    open: (page) => openMapFilter(page, "few"),
  },
  {
    // More than 12 idle outposts (owner, 9 Dec 2026): no jump buttons, Next idle alone, "300 of 300".
    id: "map-filter-many",
    label: "Map filter panel, 300 idle outposts",
    panel: ".mr2-filter",
    items: ".mr2-filter__switch, .mr2-filter__next, .mr2-filter__chip",
    tabs: false,
    inSight: ".mr2-filter__title, .mr2-filter__next, .mr2-filter__clear",
    open: (page) => openMapFilter(page, "many"),
  },
  {
    // Next idle on the map while the panel is shut (a phone shuts it after each jump): its widest
    // count, "300 of 300", and its close, all in sight.
    id: "map-idle-nav",
    label: "Next idle on the map",
    panel: ".mr2-idle-nav",
    items: null,
    tabs: false,
    inSight: ".mr2-idle-nav__next, .mr2-idle-nav__close",
    // No body: the button is what must show.
    list: ".mr2-idle-nav__next",
    open: (page) => openMapFilter(page, "nav"),
  },
  {
    // "Graphics stopped" (patch 9.3): the graphics were lost and not back, the
    // screen is blank. Title and Reload in sight at every size; no close (it
    // goes by itself when the graphics come back).
    id: "graphics-stopped",
    label: "Graphics stopped",
    panel: ".graphics-stopped__panel",
    items: null,
    tabs: false,
    closeButton: null,
    inSight: ".graphics-stopped__reload",
    open: openGraphicsStopped,
  },
  {
    // The Frozen Wasteland's map room (Frostmaw), the Glacier Diorama, Modern, a damaged yard
    // picked: the top bar, the docks, the zoom and the yard's card with Attack all in sight.
    id: "wasteland-room",
    label: "Frozen Wasteland map room",
    panel: ".wl-room__card",
    items: null,
    tabs: false,
    inSight: ".wl-room__title, .wl-room__back, .wl-room__zoom-btn, .wl-room__friends, .wl-card__view, .wl-card__go",
    open: (page) => openWastelandRoom(page, "modern"),
  },
  {
    // The same in the Classic look (the Flash skin's windows, the Classic paintings).
    id: "wasteland-room-classic",
    label: "Frozen Wasteland map room, Classic",
    panel: ".wl-room__card",
    items: null,
    tabs: false,
    inSight: ".wl-room__title, .wl-room__back, .wl-room__zoom-btn, .wl-room__friends, .wl-card__view, .wl-card__go",
    open: (page) => openWastelandRoom(page, "classic"),
  },
  {
    // The everyday Wasteland's room (docs/design/everyday-wasteland.md): solo, so no friends' calls button and no call for help.
    id: "wasteland-room-everyday",
    label: "Everyday Frozen Wasteland map room",
    panel: ".wl-room__card",
    items: null,
    tabs: false,
    inSight: ".wl-room__title, .wl-room__back, .wl-room__zoom-btn, .wl-card__view, .wl-card__go",
    open: (page) => openWastelandRoom(page, "modern", false, false, true),
  },
  {
    // The everyday Wasteland's room (docs/design/everyday-wasteland.md): solo, so no friends' calls button and no call for help.
    id: "wasteland-room-everyday-classic",
    label: "Everyday Frozen Wasteland map room, Classic",
    panel: ".wl-room__card",
    items: null,
    tabs: false,
    inSight: ".wl-room__title, .wl-room__back, .wl-room__zoom-btn, .wl-card__view, .wl-card__go",
    open: (page) => openWastelandRoom(page, "classic", false, false, true),
  },
  {
    // The Wasteland's "who helped" note (patch 11.9): once, over the map room, a line a friend's paid help and OK.
    id: "wasteland-helped-note",
    label: "Frozen Wasteland who-helped note",
    panel: ".wl-helped-note",
    items: null,
    tabs: false,
    inSight: ".wl-helped-note .panel__title, .wl-helped-note__line, .wl-helped-note .fame-button, .wl-helped-note__ok",
    open: (page) => openWastelandRoom(page, "modern", true),
  },
  {
    id: "wasteland-helped-note-classic",
    label: "Frozen Wasteland who-helped note, Classic",
    panel: ".wl-helped-note",
    items: null,
    tabs: false,
    inSight: ".wl-helped-note .panel__title, .wl-helped-note__line, .wl-helped-note .fame-button, .wl-helped-note__ok",
    open: (page) => openWastelandRoom(page, "classic", true),
  },
  {
    // The helper's thank-you note (patch 11.10): the same note, once, over the helper's own map.
    id: "wasteland-thanks-note",
    label: "Frozen Wasteland helper thank-you note",
    panel: ".wl-helped-note--thanks",
    items: null,
    tabs: false,
    inSight: ".wl-helped-note--thanks .panel__title, .wl-helped-note--thanks .wl-helped-note__line, .wl-helped-note--thanks .wl-helped-note__ok",
    open: (page) => openWastelandRoom(page, "modern", false, true),
  },
  {
    id: "wasteland-thanks-note-classic",
    label: "Frozen Wasteland helper thank-you note, Classic",
    panel: ".wl-helped-note--thanks",
    items: null,
    tabs: false,
    inSight: ".wl-helped-note--thanks .panel__title, .wl-helped-note--thanks .wl-helped-note__line, .wl-helped-note--thanks .wl-helped-note__ok",
    open: (page) => openWastelandRoom(page, "classic", false, true),
  },
  {
    // A Frozen Wasteland yard's View bar (owner, 12 Dec 2026) at its longest, over the yard: title, why it waits, Help attack, Back.
    id: "wasteland-view",
    label: "Frozen Wasteland yard View bar",
    panel: ".wl-view",
    items: null,
    tabs: false,
    inSight: ".wl-view .panel__title, .wl-view__line, .wl-view__go, .wl-view__back",
    open: (page) => openWastelandViewBar(page, "modern"),
  },
  {
    id: "wasteland-view-classic",
    label: "Frozen Wasteland yard View bar, Classic",
    panel: ".wl-view",
    items: null,
    tabs: false,
    inSight: ".wl-view .panel__title, .wl-view__line, .wl-view__go, .wl-view__back",
    open: (page) => openWastelandViewBar(page, "classic"),
  },
  {
    // The Yard Planner's "Restore it?" (owner, 20 Dec 2026): two answers, no close.
    id: "planner-draft",
    label: "Yard Planner unsaved plan",
    panel: ".planner-draft",
    items: null,
    tabs: false,
    closeButton: null,
    open: openPlannerDraft,
  },
  {
    // Monster Dominion's yard (beta 13): its dock, every button in sight.
    id: "dominion-yard",
    label: "Monster Dominion yard dock",
    panel: ".yard-dock",
    items: null,
    tabs: false,
    closeButton: null,
    inSight: "[data-dock]",
    hud: true,
    open: (page) => openDominion(page, "yard"),
  },
  {
    // The map's strip: the war dial on the day, a target. Covered by nothing.
    id: "dominion-map",
    label: "Monster Dominion map strip",
    panel: ".dominion-map-actions",
    items: null,
    tabs: false,
    closeButton: null,
    inSight: ":is(.mr2-tool, .war-dial)",
    hud: true,
    open: (page) => openDominion(page, "map"),
  },
  {
    // The leaderboard behind the event's Board button: one pinned sheet whose list scrolls.
    id: "dominion-board",
    label: "Monster Dominion leaderboard",
    panel: ".dm-board",
    items: "li.dm-rank",
    tabs: false,
    open: async (page) => {
      if (!(await openDominion(page, "yard"))) return false;
      await page.locator('[data-dock="board"]').first().click();
      await page.locator(".dm-board").first().waitFor();
      return true;
    },
  },
  {
    // Find beside the event's wider tool row (the crown covered it on an iPad).
    id: "dominion-map-find",
    label: "Monster Dominion map Find",
    panel: ".mr2-find-dock",
    items: null,
    tabs: false,
    closeButton: null,
    inSight: ".mr2-find__button",
    hud: true,
    open: (page) => openDominion(page, "map"),
  },
  {
    // Moving monsters on the event map: the event's strip and tools stand aside.
    id: "dominion-move",
    label: "Monster Dominion move monsters tray",
    panel: ".xfer-tray",
    items: ".xfer-chip",
    tabs: false,
    open: (page) => openDominion(page, "move"),
  },
  {
    id: "dominion-build",
    label: "Monster Dominion outpost Build",
    panel: ".build-menu",
    items: ".build-tile",
    tabs: true,
    open: (page) => openDominion(page, "build"),
  },
  {
    id: "dominion-kits",
    label: "Monster Dominion Starter Kits",
    panel: ".kit-picker",
    items: ".starter-card",
    tabs: false,
    open: (page) => openDominion(page, "kits"),
  },
  // An outpost's own monster windows, full: its queues, Housing, Juicer and Bunker.
  // A hatch window's first list is its queue: on a phone on its side the
  // monsters start below it, as in the normal game.
  ...(
    [
      ["dominion-hatchery", "Hatchery", "queues", 13, ".hatch-slot"],
      ["dominion-hcc", "Hatchery Control Centre", "army", 16, ".hatch-slot"],
      ["dominion-housing", "Housing", "army", 15, ".housing-living__tile"],
      ["dominion-juicer", "Monster Juicer", "army", 9, ".housing-juice__row"],
      ["dominion-bunker", "Monster Bunker", "army", 22, ".bunker__row"],
    ] as const
  ).map(([id, name, view, type, items]): WindowCase => ({
    id,
    label: `Monster Dominion outpost ${name}`,
    panel: ".building-window",
    items,
    tabs: false,
    // The Bunker's two lists scroll inside the window's own scroll box.
    ...(type === 22 && { list: ".housing__scroll" }),
    open: async (page) => (await openDominion(page, view)) && openBuildingWindow(page, type),
  })),
  {
    // The normal repair window with its one answer.
    id: "dominion-repair",
    label: "Monster Dominion Call the repairman!",
    panel: ".damage-window",
    items: null,
    tabs: false,
    closeButton: ".damage-window__start",
    inSight: ".damage-window__picture, .damage-window__words, .damage-window__actions > .btn",
    open: (page) => openDominion(page, "damaged"),
  },
];

/** The windows checked again with World chat open and full (the iPad report's open question). */
export const CHAT_WINDOWS: readonly string[] = ["build", "goals"];

/** At most this many tabs per window are clicked through (time on CI). */
export const MAX_TABS = 8;
