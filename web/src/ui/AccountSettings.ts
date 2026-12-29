/**
 * The Settings dialog, opened from the account menu, in four tabs (owner,
 * 5 Nov 2026): Account (the player's own profile, username, Shiny Lock), Look and sound,
 * Social (world chat, country, the privacy switches, blocked and muted
 * players), and Notifications (owner 11 Nov 2026: which categories reach the
 * bell, kept on the account, `ui/notifications/NotificationSettings.ts`). "World
 * chat", "Game effects" and "Look and sound" are kept in this browser only: no
 * server, except the volume sliders, which the account menu has too
 * (`ui/SoundSliders.ts`).
 *
 * The Account tab opens with the player's own profile (owner, 13 Nov 2026:
 * the menu's "Profile" item moved here): photo, the no-photo critter, bio,
 * and "Preview" to see it as others do (`ui/profile/OwnProfileSection.ts`).
 *
 * Username and Shiny Lock are server rules this only fronts. A rename keeps the game's username
 * rules and a long cooldown (`changeUsername.ts`); Shiny Lock makes the server
 * refuse every Shiny spend until it is turned off again (`shinyLock.ts`).
 */

import { reduceEffects, setReduceEffects } from "@/game/attack/juice";
import { setWeatherChoice, WEATHER_CHOICES, weatherChoice, type WeatherChoice } from "@/game/yard/ambient/weather";
import { smoothQualityLowered, smoothWeatherClear } from "@/game/smooth/smoothMarks";
import {
  LOOK_CHOICES,
  lookChoice,
  setLookChoice,
  setTimeChoice,
  TIME_CHOICES,
  timePick,
  type TimeChoice,
} from "@/game/yard/ambient/yardChoice";
import { DEFAULT_TAKE_ID } from "@/game/yard/ambient/takes";
import { ambientSoundOn, setAmbientSoundOn } from "@/game/sound/ambientSound";
import { livingYardOn } from "@/game/yard/ambient/ship";
import type { AvatarPicker } from "@/ui/AvatarPicker";
import { OwnProfileSection } from "@/ui/profile/OwnProfileSection";
import type { ProfileApi } from "@/ui/profile/OwnProfileControls";
import { SoundSliders } from "@/ui/SoundSliders";
import { changeUsername, fetchAccount, setShinyLocked, setSmartMoving, type AccountInfo } from "@/api/account";
import {
  fetchBlocked,
  fetchMuted,
  setPrivacy,
  unblockPlayer,
  unmutePlayer,
  type BlockedPlayer,
  type PrivacySettings,
} from "@/api/privacy";
import { setCountry, type CountrySettings } from "@/api/country";
import { countryLabelNodes } from "@/ui/countryFlag";
import { worldChat } from "@/game/chat/chatSession";
import { CountryPicker } from "@/ui/CountryPicker";
import { infoKey } from "@/ui/infoKey";
import { whyWrap } from "@/ui/yard/whyBubble";
import "@/ui/styles/country.css";
import { ApiError, NetworkError } from "@/api/http";
import { usernameProblem } from "@/game/account/rules/accountRules";
import { getSession } from "@/api/auth";
import { noteStylePicked } from "@/game/accountStyle";
import { classicLook, saveClassicLook, savedClassicLook, saveMusicChoice, savedMusicChoice, type MusicChoice } from "@/game/classicLook";
import { setWorldChatOn, worldChatOn } from "@/game/chat/worldChatSetting";
import { effectsQuality, screenShakeOn, setEffectsQuality, setScreenShake, type EffectsQuality } from "@/game/attack/juice";
import {
  deviceDefaultQuality,
  quality as downloadQuality,
  qualityChoice,
  setQuality,
  type Quality,
} from "@/game/quality";
import { safeModeCap } from "@/game/safeMode";
import { isTouchDevice } from "@/game/touchDevice";
import { noteShinyLock } from "@/game/shinyLock";
import { savedFontChoice, setFontChoice, type FontChoice } from "@/ui/fontChoice";
import { HUD_SIZES, savedHudSize, setHudSize, type HudSize } from "@/ui/hudSize";
import { setViewButtons, viewButtonsOn } from "@/ui/yard/ViewButtons";
import { Popup } from "@/ui/Popup";
import { reportLook } from "@/app/lookReport";
import { applyByReload, RELOAD_TEXT } from "@/app/settingsReload";
import { settingsOpenAt, type SettingsPlace } from "@/app/settingsReopen";
import { groundPicker } from "./groundPicker";
import { NOTIFICATION_SETTINGS_TEXT, notificationSettingsSection } from "@/ui/notifications/NotificationSettings";

export const SETTINGS_TEXT = {
  title: "Settings",
  tabAccount: "Account",
  tabLook: "Look and sound",
  tabSocial: "Social",
  tabNotifications: "Notifications",
  /** The two long tab words, shortened on a phone so all four tabs fit. */
  tabLookShort: "Look",
  tabNotificationsShort: "Alerts",
  reduceLabel: "Reduce effects",
  reduceHint: "Turns off screen shake, hit pauses and slow motion in attacks, with fewer particles.",
  loadFailed: "Could not load your account. Try again.",
  usernameLabel: "Username",
  usernameHint: "2 to 12 letters, numbers or underscores. You can change it once every 6 months.",
  change: "Change username",
  shinyLabel: "Shiny Lock",
  shinyHint: "Hides your Shiny (the counter shows a lock) and stops you spending it. Your Shiny is kept.",
  shinyFailed: "Could not save the Shiny Lock setting. Try again.",
  attacksTitle: "Attacks",
  smartMovingLabel: "Smart moving",
  smartMovingHint: "Offer to move your saved army in range before camp attacks.",
  smartMovingFailed: "Could not save Smart moving. Try again.",
  privacyTitle: "Privacy",
  hideOnlineLabel: "Show when I'm online",
  hideOnlineHint: "When off, friends see no online dot or last-seen time.",
  friendRequestsLabel: "Accept friend requests",
  friendRequestsHint: "When off, nobody can send you a friend request.",
  privacyFailed: "Could not save that privacy setting. Try again.",
  chatLabel: "World chat",
  chatHint: "Off hides the chat box and stops chat messages.",
  countryTitle: "Country",
  countryNotSet: "Not set",
  countryHint: "Pick your country to get its own chat room beside Global.",
  countryRoom: "Your country has its own chat room, next to Global in the chat box.",
  countryFailed: "Could not save your country. Try again.",
  blockedTitle: "Blocked players",
  blockedNone: "You have not blocked anyone.",
  blockedLoadFailed: "Could not load your blocked players.",
  blockedSearch: "Search blocked players",
  unblock: "Unblock",
  unblockAsk: (name: string) => `Unblock ${name}?`,
  unblockFailed: "Could not unblock that player. Try again.",
  mutedTitle: "Muted players",
  mutedNone: "You have not muted anyone.",
  mutedLoadFailed: "Could not load your muted players.",
  mutedSearch: "Search muted players",
  unmute: "Unmute",
  unmuteAsk: (name: string) => `Unmute ${name}?`,
  unmuteFailed: "Could not unmute that player. Try again.",
  noMatch: "No match.",
  confirm: "Confirm",
  cancel: "Cancel",
  effectsTitle: "Game effects",
  shakeLabel: "Screen shake",
  shakeHint: "The screen jolts on big hits in a fight.",
  shakeReducedHint: "Off, because your device asks for less motion.",
  qualityLabel: "Effects",
  qualityFull: "Full",
  qualityLow: "Low",
  qualityHint: "Low draws fewer sparks and glows, for slower phones. Phones start on Low.",
  lookTitle: "Look and sound",
  lookLabel: "Style",
  lookModern: "Modern",
  lookClassic: "Classic (original Flash)",
  lookHint: "Classic: the original buildings, monsters and effects. Windows stay the same. The game reloads to switch.",
  musicLabel: "Music",
  musicStyle: "Same as Style",
  musicNew: "New",
  musicFlash: "Original Flash",
  musicHint: "The yard tune, whatever the Style.",
  lookFailed: "Could not save this in your browser. Check that site data is allowed.",
  viewButtonsLabel: "View buttons",
  viewButtonsHint: "Zoom in, zoom out, sound and full screen as small buttons on the right of your yard.",
  hudSizeLabel: "HUD size",
  hudSizeHint: "How big your yard's buttons, resources and folded chat are. Windows stay the same. A small screen grows them as far as they fit.",
  fontLabel: "Font",
  fontGame: "Game font",
  fontClear: "Clear",
  fontReadable: "Extra readable",
  fontHint: {
    game: "The game's own round letters everywhere.",
    clear: "Game letters for titles, plainer letters for the rest.",
    readable: "Plain letters that are easy to tell apart, everywhere.",
  },
  yardTitle: "Your yard",
  yardLookLabel: "Look",
  yardTimeLabel: "Daydream time",
  yardTime: { real: "Real", dawn: "Dawn", day: "Day", dusk: "Dusk", night: "Night", fast: "Fast" } as Record<TimeChoice, string>,
  yardTimeHint: "Only in Daydream. Play is always day.",
  yardTimeFastHint: "Only in Daydream: a day and night in 24 minutes.",
  weatherLabel: "Weather",
  weather: {
    auto: "Auto",
    clear: "Clear",
    sunny: "Sunny",
    cloudy: "Cloudy",
    windy: "Windy",
    drizzle: "Drizzle",
    rain: "Rain",
    snow: "Snow",
    snowstorm: "Snowstorm",
  } as Record<WeatherChoice, string>,
  weatherHint: "Auto changes by itself, with the time of year.",
  /** The smoothness guard set the yard's weather to Clear (patch 11.6, `game/smooth/`). */
  weatherHintSmooth: "Set to Clear to keep the game smooth. Pick a weather to change it.",
  weatherSoundsLabel: "Weather sounds",
  weatherSoundsHint: "Soft rain, wind and night sounds in your yard, at the sound volume.",
  downloadLabel: "Quality",
  downloadHigh: "High",
  downloadMedium: "Medium",
  downloadLow: "Low",
  downloadHint: {
    high: "Sharpest monsters. Music plays at once.",
    medium: "Lighter monsters and music. Music waits until you turn it on.",
    low: "For slow internet: lightest monsters, music off, slower map updates.",
  },
  /** Medium as this device's default, not picked: its music plays as normal (`musicHeld`). */
  downloadHintDeviceMedium: "Lighter monsters and music.",
  /** Low as this device's default, not picked: WebGL draws in software (`defaultQuality`; it may have a card Chrome is not using); its music plays. */
  downloadHintDeviceLow: "Set for this browser's graphics: lightest monsters.",
  /** High on a phone or tablet: its monsters are Medium's (`monsterSheetLevel`). */
  downloadHintTouchHigh: "On phones and tablets, High uses lighter monsters.",
  /** A level safe mode put the game on (`game/safeMode.ts`), not picked. */
  downloadHintSafeMode: "Lowered because loading failed twice. Pick a level to change it.",
  /** A level the smoothness guard put the yard or Map Room 2 on (patch 11.6, `game/smooth/`), not picked. */
  downloadHintSmooth: "Lowered to keep the game smooth. Pick a level to change it.",
} as const;

/** "You can change your username again on 3 Mar 2027." for the cooldown line. */
export const cooldownText = (nextChangeAt: string): string =>
  `You can change your username again on ${new Date(nextChangeAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}.`;

/** What a failed save says. */
export const settingsFailure = (caught: unknown): string => {
  if (caught instanceof NetworkError) return "Could not reach the server. Try again.";
  if (caught instanceof ApiError) return caught.message;
  return "Something went wrong. Try again.";
};

export interface AccountSettingsOptions {
  /** Where the dialog is mounted: the overlay's modal layer. */
  readonly container: HTMLElement;
  /** Called with the new name after a successful rename. */
  readonly onRenamed?: (username: string) => void;
  /** The account menu's avatar picker; without it the Account tab has none. */
  readonly avatarPicker?: AvatarPicker;
  /**
   * The signed-in player, whose photo and bio the Account tab edits; without
   * it the tab has only the picker. `api` is for tests.
   */
  readonly profile?: { readonly userid: number; readonly api?: ProfileApi };
  /**
   * Where Settings was when its own reload fired (owner, 11 Dec 2026): it
   * opens on that tab, scrolled as it was, the changed row focused
   * (`app/settingsReopen.ts`).
   */
  readonly place?: SettingsPlace;
}

type SettingsTab = "account" | "look" | "social" | "notifications";

const SETTINGS_TABS: readonly { id: SettingsTab; label: string; short?: string }[] = [
  { id: "account", label: SETTINGS_TEXT.tabAccount },
  { id: "look", label: SETTINGS_TEXT.tabLook, short: SETTINGS_TEXT.tabLookShort },
  { id: "social", label: SETTINGS_TEXT.tabSocial },
  { id: "notifications", label: SETTINGS_TEXT.tabNotifications, short: SETTINGS_TEXT.tabNotificationsShort },
];

interface SettingsTabs {
  readonly panes: Record<SettingsTab, HTMLElement>;
  /** The box the panes scroll in. */
  readonly scroll: HTMLElement;
  readonly active: () => SettingsTab;
  readonly show: (id: SettingsTab) => void;
}

const isSettingsTab = (id: string): id is SettingsTab => SETTINGS_TABS.some((tab) => tab.id === id);

/**
 * The tab strip and its four panes, the Account tab showing. Only the panes
 * scroll, in their own box under the strip, so the tabs never scroll out of
 * sight (owner, 6 Nov 2026).
 */
const settingsTabs = (body: HTMLElement): SettingsTabs => {
  const strip = document.createElement("div");
  strip.className = "tabs tab-row account-settings__tabs";
  strip.setAttribute("role", "tablist");
  strip.setAttribute("aria-label", SETTINGS_TEXT.title);
  const tabs = new Map<SettingsTab, HTMLButtonElement>();
  const panes = {} as Record<SettingsTab, HTMLElement>;
  const scroll = document.createElement("div");
  scroll.className = "tab-scroll account-settings__scroll";
  let active: SettingsTab = "account";
  const show = (id: SettingsTab): void => {
    // Another tab opens at its top.
    if (id !== active) scroll.scrollTop = 0;
    active = id;
    for (const [tabId, tab] of tabs) {
      const on = tabId === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      panes[tabId].hidden = !on;
    }
  };
  for (const { id, label, short } of SETTINGS_TABS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "tabs__tab account-settings__tab";
    tab.id = `account-settings-tab-${id}`;
    tab.dataset["tab"] = id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `account-settings-pane-${id}`);
    if (short) {
      // Both words are in the tab; the CSS shows the short one on a phone
      // (ui.css `.account-settings__tab-short`), hiding the other entirely,
      // so the tab's name is always the word on screen.
      const long = document.createElement("span");
      long.className = "account-settings__tab-long";
      long.textContent = label;
      const brief = document.createElement("span");
      brief.className = "account-settings__tab-short";
      brief.textContent = short;
      tab.append(long, brief);
    } else {
      tab.textContent = label;
    }
    tab.addEventListener("click", () => show(id));
    strip.append(tab);
    tabs.set(id, tab);
    const pane = document.createElement("div");
    pane.className = "account-settings__pane";
    pane.id = `account-settings-pane-${id}`;
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-labelledby", tab.id);
    panes[id] = pane;
  }
  strip.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const ids = SETTINGS_TABS.map((tab) => tab.id);
    const at = ids.indexOf(active);
    const next = ids[(at + (event.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length]!;
    show(next);
    tabs.get(next)?.focus();
    event.preventDefault();
  });
  scroll.append(panes.account, panes.look, panes.social, panes.notifications);
  body.append(strip, scroll);
  show(active);
  return { panes, scroll, active: () => active, show };
};

/** The control whose change last reloaded the game, by id (`reloadWords`). */
let reloadRow: string | null = null;

/** How far below the scroll box's top `row` shows, in pixels. */
const rowTopIn = (scroll: HTMLElement, row: HTMLElement): number =>
  row.getBoundingClientRect().top - scroll.getBoundingClientRect().top;

/** Where this Settings is now, for the reload (`app/settingsReopen.ts`); null once it is gone. */
const placeOf = (popup: Popup, tabs: SettingsTabs): SettingsPlace | null => {
  if (!popup.element.isConnected) return null;
  const row = reloadRow ? popup.element.querySelector<HTMLElement>(`#${reloadRow}`) : null;
  return {
    tab: tabs.active(),
    scroll: tabs.scroll.scrollTop,
    row: row ? reloadRow : null,
    rowTop: row ? rowTopIn(tabs.scroll, row) : null,
  };
};

/**
 * Back where Settings was before its reload: the tab, the changed row at the
 * same height in the box (else the same offset), and that row focused.
 */
const restorePlace = (popup: Popup, tabs: SettingsTabs, place: SettingsPlace): void => {
  if (!isSettingsTab(place.tab)) return;
  tabs.show(place.tab);
  tabs.scroll.scrollTop = place.scroll;
  const row = place.row ? popup.element.querySelector<HTMLElement>(`#${place.row}`) : null;
  if (!row || row.closest("[hidden]")) return;
  const settle = (): void => {
    if (place.rowTop !== null) tabs.scroll.scrollTop += rowTopIn(tabs.scroll, row) - place.rowTop;
  };
  settle();
  row.focus({ preventScroll: true });
  // The game's fonts may still be on their way and move the row: put it back once they are in.
  void document.fonts?.ready.then(() => {
    if (popup.element.isConnected && document.activeElement === row) settle();
  });
};

/**
 * `element` with a "?" key beside it, in one row; once only.
 */
const keyBeside = (element: HTMLElement, hint: HTMLElement, label: string): void => {
  if (element.parentElement?.classList.contains("account-settings__heading-row")) return;
  const row = document.createElement("div");
  row.className = "account-settings__heading-row";
  element.replaceWith(row);
  row.append(element, infoKey(() => hint.textContent ?? "", label));
};

/**
 * Each setting's line of small print goes behind a "?" key on its row (owner,
 * 18 Dec 2026: "too wordy", "replace text with graphic where possible"): the
 * window shows the switches and lists, a tap on "?" says what one does. The
 * line stays in the page as the control's description for a screen reader
 * (kit-dialogs.css hides it from sight), and shows again whenever it changes
 * after the window opened: "Applying…", a failed save, a new name, which the
 * player must see. A line with no row of its own (the Loading line, an empty
 * list) stays as it is.
 */
export const tuckHints = (root: HTMLElement): void => {
  for (const hint of root.querySelectorAll<HTMLElement>(".field__hint")) {
    if (hint.classList.contains("account-settings__hint--tucked") || hint.closest(".notif-settings")) continue;
    const before = hint.previousElementSibling;
    const section = hint.closest(".account-settings__section");
    const field = hint.parentElement?.classList.contains("field") ? hint.parentElement : null;
    if (before instanceof HTMLElement && before.classList.contains("account-settings__toggle")) {
      const words = before.querySelector(":scope > span")?.textContent ?? "this setting";
      before.append(infoKey(() => hint.textContent ?? "", words, before.tagName === "LABEL"));
    } else if (before instanceof HTMLElement && before.classList.contains("ground-picker__row")) {
      const label = hint.parentElement?.querySelector<HTMLElement>(".ground-picker__label");
      if (!label) continue;
      keyBeside(label, hint, label.textContent ?? "");
    } else if (field) {
      const label = field.querySelector<HTMLElement>(".field__label");
      if (!label) continue;
      keyBeside(label, hint, label.textContent ?? "");
    } else {
      const heading = section?.querySelector<HTMLElement>(":scope > .account-settings__heading, :scope > .account-settings__heading-row > .account-settings__heading");
      if (!heading || !(before instanceof HTMLElement) || before.classList.contains("country-picker")) continue;
      keyBeside(heading, hint, heading.textContent ?? "");
    }
    hint.classList.add("account-settings__hint--tucked");
    const first = hint.textContent;
    if (typeof MutationObserver === "function") {
      new MutationObserver(() => hint.classList.toggle("account-settings__hint--news", hint.textContent !== first)).observe(hint, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  }
};

/** Opens the dialog; returns it so a caller can close it. */
export const openAccountSettings = (options: AccountSettingsOptions): Popup => {
  let ownProfile: OwnProfileSection | null = null;
  let closed = (): void => undefined;
  const popup = new Popup({
    title: SETTINGS_TEXT.title,
    // `kit win-settings`: the junkyard kit (kit.css, kit-dialogs.css; window
    // roll-out batch 6, owner 18 Dec 2026), its root class for a background variant.
    className: "account-settings-popup kit win-settings",
    onClose: () => {
      closed();
      ownProfile?.destroy();
    },
  });
  const body = document.createElement("div");
  body.className = "account-settings";
  const status = document.createElement("p");
  status.className = "field__hint";
  status.textContent = "Loading…";
  const tabs = settingsTabs(body);
  const { panes } = tabs;
  reloadRow = null;
  // The profile loads on its own; the picker and the Look and sound tab need
  // nothing from the account's load.
  if (options.profile) {
    ownProfile = new OwnProfileSection({
      userid: options.profile.userid,
      container: options.container,
      ...(options.avatarPicker && { avatarPicker: options.avatarPicker }),
      ...(options.profile.api && { api: options.profile.api }),
    });
    panes.account.append(ownProfile.element);
  } else if (options.avatarPicker) panes.account.append(options.avatarPicker.element);
  panes.account.append(status);
  panes.look.append(lookSection(), ...(livingYardOn() && !classicLook() ? [yardSection()] : []), effectsSection());
  tuckHints(panes.look);
  popup.setContent(body).mount(options.container);
  // A Style, Music or Monster detail reload while this is open brings it back here (owner, 11 Dec 2026).
  closed = settingsOpenAt(() => placeOf(popup, tabs));
  if (options.place) restorePlace(popup, tabs, options.place);
  void ownProfile?.load();

  fetchAccount().then(
    (account) => {
      noteShinyLock(account.shinyLocked);
      status.remove();
      panes.account.append(usernameSection(account, options), shinySection(account), attacksSection(account.smartMoving));
      // Country last: its long list would push the switches out of sight.
      panes.social.append(chatSection(), privacySection(account.privacy), countrySection(account.country));
      panes.notifications.append(notificationSettingsSection(account.notificationsOff));
      tuckHints(panes.account);
      tuckHints(panes.social);
    },
    () => {
      status.textContent = SETTINGS_TEXT.loadFailed;
      status.classList.add("field__hint--error");
      // Kept in this browser, so it works without the server.
      panes.social.append(chatSection());
      // Kept on the account: nothing to show without it.
      const failed = document.createElement("p");
      failed.className = "field__hint field__hint--error";
      failed.textContent = NOTIFICATION_SETTINGS_TEXT.loadFailed;
      panes.notifications.append(failed);
    },
  );
  return popup;
};

const usernameSection = (account: AccountInfo, options: AccountSettingsOptions): HTMLElement => {
  const section = document.createElement("form");
  section.className = "account-settings__section";
  section.noValidate = true;

  const wrapper = document.createElement("div");
  wrapper.className = "field";
  const label = document.createElement("label");
  label.className = "field__label";
  label.htmlFor = "settings-username";
  label.textContent = SETTINGS_TEXT.usernameLabel;
  const input = document.createElement("input");
  input.className = "field__input";
  input.id = "settings-username";
  input.value = account.username;
  input.autocapitalize = "none";
  input.spellcheck = false;
  input.autocomplete = "off";
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-username-hint";
  hint.setAttribute("aria-live", "polite");
  input.setAttribute("aria-describedby", hint.id);
  wrapper.append(label, input, hint);

  const button = document.createElement("button");
  button.type = "submit";
  button.className = "btn btn--primary";
  button.textContent = SETTINGS_TEXT.change;

  const setHint = (text: string, kind: "error" | "ok" | null): void => {
    hint.textContent = text;
    hint.classList.toggle("field__hint--error", kind === "error");
    hint.classList.toggle("field__hint--ok", kind === "ok");
  };
  const lock = (until: string, prefix = ""): void => {
    input.disabled = true;
    button.disabled = true;
    // Greyed, and a tap says until when (whyBubble.ts; rule 7, window-layout.md).
    button.title = cooldownText(until);
    setHint(`${prefix}${cooldownText(until)}`, prefix ? "ok" : null);
  };

  if (!account.canChangeUsername && account.nextChangeAt) lock(account.nextChangeAt);
  else setHint(SETTINGS_TEXT.usernameHint, null);

  section.append(wrapper, whyWrap(button, "account-settings__change"));
  section.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (name === account.username) return;
    const problem = usernameProblem(name);
    if (problem) {
      input.setAttribute("aria-invalid", "true");
      setHint(problem, "error");
      return;
    }
    input.removeAttribute("aria-invalid");
    button.disabled = true;
    changeUsername(name).then(
      (result) => {
        options.onRenamed?.(result.username);
        input.value = result.username;
        lock(result.nextChangeAt, `Your username is now ${result.username}. `);
      },
      (caught: unknown) => {
        input.setAttribute("aria-invalid", "true");
        setHint(settingsFailure(caught), "error");
        button.disabled = false;
      },
    );
  });
  return section;
};

const shinySection = (account: AccountInfo): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";

  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "settings-shiny-lock";
  box.checked = account.shinyLocked;
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.shinyLabel;
  row.append(box, words);

  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-shiny-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.shinyHint;
  box.setAttribute("aria-describedby", hint.id);

  box.addEventListener("change", () => {
    const wanted = box.checked;
    box.disabled = true;
    hint.classList.remove("field__hint--error");
    setShinyLocked(wanted).then(
      (stored) => {
        box.checked = stored;
        noteShinyLock(stored);
        hint.textContent = SETTINGS_TEXT.shinyHint;
        box.disabled = false;
      },
      () => {
        box.checked = !wanted;
        hint.textContent = SETTINGS_TEXT.shinyFailed;
        hint.classList.add("field__hint--error");
        box.disabled = false;
      },
    );
  });

  section.append(row, hint);
  return section;
};

/**
 * The player's country (owner 3 Nov 2026): what is stored now, and a
 * searchable list that saves on a pick. A country with a room switches the
 * chat box to it at once (`worldChat.setCountryRoom`).
 */
const countrySection = (stored: CountrySettings): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.countryTitle;

  const now = document.createElement("p");
  now.className = "account-settings__country-now";
  now.id = "settings-country-now";
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-country-hint";
  hint.setAttribute("aria-live", "polite");

  const show = (settings: CountrySettings): void => {
    if (settings.country) now.replaceChildren(...countryLabelNodes(settings.country));
    else now.textContent = SETTINGS_TEXT.countryNotSet;
    hint.textContent = settings.countryChannel ? SETTINGS_TEXT.countryRoom : SETTINGS_TEXT.countryHint;
    hint.classList.remove("field__hint--error");
  };
  show(stored);

  const picker = new CountryPicker({
    selected: stored.country,
    onPick: (code) => {
      picker.setDisabled(true);
      setCountry(code).then(
        (settings) => {
          picker.setSelected(settings.country);
          picker.setDisabled(false);
          show(settings);
          worldChat.setCountryRoom(settings.countryChannel, settings.country);
        },
        () => {
          picker.setDisabled(false);
          hint.textContent = SETTINGS_TEXT.countryFailed;
          hint.classList.add("field__hint--error");
        },
      );
    },
  });
  picker.search.id = "settings-country-search";
  picker.search.setAttribute("aria-describedby", hint.id);

  section.append(heading, now, hint, picker.element);
  return section;
};

/**
 * Attacks: "Smart moving" (beta 9, owner 24 Nov 2026), on by default and kept
 * on the account, so it holds on every device. While on, Attack on a Map Room
 * 2 camp offers to move its saved Repeat army in from the player's other yards.
 */
const attacksSection = (on: boolean): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.attacksTitle;
  section.append(
    heading,
    privacyToggle(
      "settings-smart-moving",
      SETTINGS_TEXT.smartMovingLabel,
      SETTINGS_TEXT.smartMovingHint,
      on,
      setSmartMoving,
      SETTINGS_TEXT.smartMovingFailed,
    ),
  );
  return section;
};

/** One switch that saves as soon as it is flipped and goes back if the save fails. */
const privacyToggle = (
  id: string,
  label: string,
  hintText: string,
  checked: boolean,
  save: (wanted: boolean) => Promise<boolean>,
  failedText: string = SETTINGS_TEXT.privacyFailed,
): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = id;
  box.checked = checked;
  const words = document.createElement("span");
  words.textContent = label;
  row.append(box, words);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = `${id}-hint`;
  hint.setAttribute("aria-live", "polite");
  hint.textContent = hintText;
  box.setAttribute("aria-describedby", hint.id);
  box.addEventListener("change", () => {
    const wanted = box.checked;
    box.disabled = true;
    hint.classList.remove("field__hint--error");
    save(wanted).then(
      (stored) => {
        box.checked = stored;
        hint.textContent = hintText;
        box.disabled = false;
      },
      () => {
        box.checked = !wanted;
        hint.textContent = failedText;
        hint.classList.add("field__hint--error");
        box.disabled = false;
      },
    );
  });
  section.append(row, hint);
  return section;
};

/**
 * "World chat" (owner, 1 Nov 2026): off takes the chat box away and closes
 * world chat's connection at once (`game/chat/worldChatSetting.ts`); on brings
 * both back, no reload.
 */
const chatSection = (): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "settings-world-chat";
  box.checked = worldChatOn();
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.chatLabel;
  row.append(box, words);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-world-chat-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.chatHint;
  box.setAttribute("aria-describedby", hint.id);
  box.addEventListener("change", () => {
    const saved = setWorldChatOn(box.checked);
    hint.textContent = saved ? SETTINGS_TEXT.chatHint : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
  });
  section.append(row, hint);
  return section;
};

/** Whether the device asks for less motion: the shake stays off then, whatever the switch says. */
const osReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Game effects (beta.5 tower attack effects): the "Screen shake" switch and
 * "Effects: Full / Low"; and "Quality: High / Medium / Low", how much the game
 * downloads (`game/quality.ts`, owner 28 Oct 2026).
 */
const effectsSection = (): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.effectsTitle;

  const shakeRow = document.createElement("label");
  shakeRow.className = "account-settings__toggle";
  const shake = document.createElement("input");
  shake.type = "checkbox";
  shake.id = "settings-screen-shake";
  const still = osReducedMotion();
  shake.checked = !still && screenShakeOn();
  shake.disabled = still;
  const shakeWords = document.createElement("span");
  shakeWords.textContent = SETTINGS_TEXT.shakeLabel;
  shakeRow.append(shake, shakeWords);
  const shakeHint = document.createElement("p");
  shakeHint.className = "field__hint";
  shakeHint.id = "settings-screen-shake-hint";
  shakeHint.textContent = still ? SETTINGS_TEXT.shakeReducedHint : SETTINGS_TEXT.shakeHint;
  shake.setAttribute("aria-describedby", shakeHint.id);
  shake.addEventListener("change", () => setScreenShake(shake.checked));

  const reduceRow = document.createElement("label");
  reduceRow.className = "account-settings__toggle";
  const reduce = document.createElement("input");
  reduce.type = "checkbox";
  reduce.id = "settings-reduce-effects";
  reduce.checked = reduceEffects();
  const reduceWords = document.createElement("span");
  reduceWords.textContent = SETTINGS_TEXT.reduceLabel;
  reduceRow.append(reduce, reduceWords);
  const reduceHint = document.createElement("p");
  reduceHint.className = "field__hint";
  reduceHint.id = "settings-reduce-effects-hint";
  reduceHint.textContent = SETTINGS_TEXT.reduceHint;
  reduce.setAttribute("aria-describedby", reduceHint.id);
  reduce.addEventListener("change", () => setReduceEffects(reduce.checked));

  const qualityRow = document.createElement("label");
  qualityRow.className = "account-settings__toggle";
  const qualityWords = document.createElement("span");
  qualityWords.textContent = SETTINGS_TEXT.qualityLabel;
  const quality = document.createElement("select");
  quality.id = "settings-effects-quality";
  quality.className = "account-settings__select";
  for (const [value, text] of [
    ["full", SETTINGS_TEXT.qualityFull],
    ["low", SETTINGS_TEXT.qualityLow],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    quality.append(option);
  }
  quality.value = effectsQuality();
  qualityRow.append(qualityWords, quality);
  const qualityHint = document.createElement("p");
  qualityHint.className = "field__hint";
  qualityHint.id = "settings-effects-quality-hint";
  qualityHint.textContent = SETTINGS_TEXT.qualityHint;
  quality.setAttribute("aria-describedby", qualityHint.id);
  quality.addEventListener("change", () => setEffectsQuality(quality.value as EffectsQuality));

  section.append(heading, reduceRow, reduceHint, shakeRow, shakeHint, qualityRow, qualityHint, ...downloadRow());
  return section;
};

/** A labelled select row (`account-settings__toggle`), with its hint line under it. */
const selectRow = (
  id: string,
  label: string,
  options: readonly (readonly [value: string, text: string])[],
  value: string,
  hintText: string,
): { row: HTMLElement; select: HTMLSelectElement; hint: HTMLParagraphElement } => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = label;
  const select = document.createElement("select");
  select.id = id;
  select.className = "account-settings__select";
  for (const [optionValue, text] of options) {
    const option = document.createElement("option");
    option.value = optionValue;
    option.textContent = text;
    select.append(option);
  }
  select.value = value;
  row.append(words, select);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = `${id}-hint`;
  hint.setAttribute("aria-live", "polite");
  hint.textContent = hintText;
  select.setAttribute("aria-describedby", hint.id);
  return { row, select, hint };
};

/**
 * The living yard (owner, 5 Dec 2026), Modern look only: the Look (Light, Buttercup,
 * Bluebell, Russet), the Daydream time (Real, Dawn, Day, Dusk, Night, Fast; owner, 6 Dec
 * 2026: normal play is always day) and the Weather (Auto
 * or one of eight), kept in this browser and shown at once
 * (`game/yard/ambient/yardChoice.ts`, `weather.ts`), and the "Weather sounds"
 * switch (`game/sound/ambientSound.ts`). In production since beta 11; gone
 * again if the living yard is switched off (`game/yard/ambient/ship.ts`).
 */
const yardSection = (): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  section.id = "settings-yard";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.yardTitle;

  const look = selectRow(
    "settings-yard-look",
    SETTINGS_TEXT.yardLookLabel,
    LOOK_CHOICES.map((one) => [one.id, one.label] as const),
    lookChoice() ?? DEFAULT_TAKE_ID,
    "",
  );
  look.hint.hidden = true;
  look.select.addEventListener("change", () => {
    const saved = setLookChoice(look.select.value);
    look.hint.hidden = saved;
    look.hint.textContent = saved ? "" : SETTINGS_TEXT.lookFailed;
    look.hint.classList.toggle("field__hint--error", !saved);
  });

  const timeHint = (choice: TimeChoice): string => (choice === "fast" ? SETTINGS_TEXT.yardTimeFastHint : SETTINGS_TEXT.yardTimeHint);
  const time = selectRow(
    "settings-yard-time",
    SETTINGS_TEXT.yardTimeLabel,
    TIME_CHOICES.map((choice) => [choice, SETTINGS_TEXT.yardTime[choice]] as const),
    timePick().choice,
    timeHint(timePick().choice),
  );
  time.select.addEventListener("change", () => {
    const choice = time.select.value as TimeChoice;
    const saved = setTimeChoice(choice);
    time.hint.textContent = saved ? timeHint(choice) : SETTINGS_TEXT.lookFailed;
    time.hint.classList.toggle("field__hint--error", !saved);
  });

  const weather = selectRow(
    "settings-weather",
    SETTINGS_TEXT.weatherLabel,
    WEATHER_CHOICES.map((choice) => [choice, SETTINGS_TEXT.weather[choice]] as const),
    // Clear while the smoothness guard holds it there, so any pick (Auto again too) is a change.
    smoothWeatherClear() ? "clear" : weatherChoice(),
    smoothWeatherClear() ? SETTINGS_TEXT.weatherHintSmooth : SETTINGS_TEXT.weatherHint,
  );
  weather.select.addEventListener("change", () => {
    const saved = setWeatherChoice(weather.select.value as WeatherChoice);
    weather.hint.textContent = saved ? SETTINGS_TEXT.weatherHint : SETTINGS_TEXT.lookFailed;
    weather.hint.classList.toggle("field__hint--error", !saved);
  });

  const soundRow = document.createElement("label");
  soundRow.className = "account-settings__toggle";
  const sound = document.createElement("input");
  sound.type = "checkbox";
  sound.id = "settings-weather-sounds";
  sound.checked = ambientSoundOn();
  const soundWords = document.createElement("span");
  soundWords.textContent = SETTINGS_TEXT.weatherSoundsLabel;
  soundRow.append(sound, soundWords);
  const soundHint = document.createElement("p");
  soundHint.className = "field__hint";
  soundHint.id = "settings-weather-sounds-hint";
  soundHint.textContent = SETTINGS_TEXT.weatherSoundsHint;
  sound.setAttribute("aria-describedby", soundHint.id);
  sound.addEventListener("change", () => setAmbientSoundOn(sound.checked));

  section.append(heading, look.row, look.hint, time.row, time.hint, weather.row, weather.hint, soundRow, soundHint);
  return section;
};

/**
 * A Style, Music or Quality change is saved, and the game reloads to show it
 * (owner, 9 Dec 2026: no more "Reload the page"): "Applying…", or what it
 * waits for (a fight, unsaved Yard Planner work; `app/settingsReload.ts`).
 */
const reloadWords = (row: string): string => {
  reloadRow = row;
  const held = applyByReload();
  return held ? RELOAD_TEXT.waits[held] : RELOAD_TEXT.applying;
};

/** What a level does, in a line; High on a phone or tablet says its monsters are the lighter ones. */
const levelHint = (level: Quality): string =>
  level === "high" && isTouchDevice() ? SETTINGS_TEXT.downloadHintTouchHigh : SETTINGS_TEXT.downloadHint[level];

/** "Quality: High / Medium / Low", with a line saying what the chosen level does. */
const downloadRow = (): HTMLElement[] => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.downloadLabel;
  const select = document.createElement("select");
  select.id = "settings-quality";
  select.className = "account-settings__select";
  for (const [value, text] of [
    ["high", SETTINGS_TEXT.downloadHigh],
    ["medium", SETTINGS_TEXT.downloadMedium],
    ["low", SETTINGS_TEXT.downloadLow],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  // Low while the smoothness guard holds the yard or the map lower, so picking the old level is a change.
  const smooth = smoothQualityLowered();
  select.value = smooth ? "low" : downloadQuality();
  row.append(words, select);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-quality-hint";
  hint.setAttribute("aria-live", "polite");
  const chosen = qualityChoice();
  hint.textContent = smooth
    ? SETTINGS_TEXT.downloadHintSmooth
    : safeModeCap() === select.value && (chosen ?? deviceDefaultQuality()) !== select.value
      ? // Lower than the choice or the device's default: safe mode's cap.
        SETTINGS_TEXT.downloadHintSafeMode
      : select.value === "medium" && chosen === null
        ? // Medium the device chose (no choice kept) does not hold the music.
          SETTINGS_TEXT.downloadHintDeviceMedium
        : select.value === "low" && chosen === null
          ? // Low the device chose (no graphics card): the music is not held either.
            SETTINGS_TEXT.downloadHintDeviceLow
          : levelHint(select.value as Quality);
  select.setAttribute("aria-describedby", hint.id);
  select.addEventListener("change", () => {
    const level = select.value as Quality;
    setQuality(level);
    reportLook();
    // The monsters on screen were drawn at the old level: the game reloads (owner, 9 Dec 2026).
    hint.textContent = `${levelHint(level)} ${reloadWords(select.id)}`;
  });
  return [row, hint];
};

/**
 * Look and sound (owner, 28 Oct 2026): Modern, or Classic, the yard art and
 * sound as Flash had them wherever Flash had a version (`game/classicLook.ts`);
 * the windows are the same in both (owner, 17 Dec 2026).
 * The yard is already drawn, so a change reloads the game (owner, 9 Dec 2026:
 * by itself, never mid-fight; `app/settingsReload.ts`).
 */
const lookSection = (): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.lookTitle;

  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.lookLabel;
  const look = document.createElement("select");
  look.id = "settings-look";
  look.className = "account-settings__select";
  for (const [value, text] of [
    ["modern", SETTINGS_TEXT.lookModern],
    ["classic", SETTINGS_TEXT.lookClassic],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    look.append(option);
  }
  look.value = savedClassicLook() ? "classic" : "modern";
  row.append(words, look);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-look-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.lookHint;
  look.setAttribute("aria-describedby", hint.id);
  // The yard ground (owner, 12 Nov 2026): the swatches of the Style shown above.
  let ground = groundPicker(look.value === "classic");
  look.addEventListener("change", () => {
    const saved = saveClassicLook(look.value === "classic");
    if (saved) {
      noteStylePicked(getSession()?.userId ?? 0);
      reportLook();
    }
    hint.textContent = saved ? reloadWords(look.id) : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
    const next = groundPicker(look.value === "classic");
    tuckHints(next);
    ground.replaceWith(next);
    ground = next;
  });

  // The volume sliders, as in the account menu (owner, 4 Nov 2026); saved with the account.
  const sound = new SoundSliders("account-settings__sound");
  section.append(heading, row, hint, ground, ...fontRows(), ...hudSizeRows(), ...viewButtonRows(), ...musicRows(), sound.element);
  return section;
};

/** The face each Font option is shown in, so the list itself is a preview. */
const FONT_PREVIEW: Record<FontChoice, string> = {
  game: '"Titan One", sans-serif',
  clear: '"Nunito", sans-serif',
  readable: '"Atkinson Hyperlegible", sans-serif',
};

/**
 * Font (owner, 4 Nov 2026: players found the font hard to read): the game font,
 * Clear or Extra readable (`ui/fontChoice.ts`). Unlike the Style, it shows at
 * once: every panel follows the font variables.
 */
const fontRows = (): HTMLElement[] => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.fontLabel;
  const font = document.createElement("select");
  font.id = "settings-font";
  font.className = "account-settings__select";
  for (const [value, text] of [
    ["game", SETTINGS_TEXT.fontGame],
    ["clear", SETTINGS_TEXT.fontClear],
    ["readable", SETTINGS_TEXT.fontReadable],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    option.style.fontFamily = FONT_PREVIEW[value];
    font.append(option);
  }
  font.value = savedFontChoice();
  row.append(words, font);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-font-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.fontHint[font.value as FontChoice];
  font.setAttribute("aria-describedby", hint.id);
  font.addEventListener("change", () => {
    const choice = font.value as FontChoice;
    const saved = setFontChoice(choice);
    if (saved) reportLook();
    hint.textContent = saved ? SETTINGS_TEXT.fontHint[choice] : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
  });
  return [row, hint];
};

/** HUD size (owner, 20 Dec 2026): 100, 115 or 130 %, shown at once in the yard behind this window (`ui/hudSize.ts`). */
const hudSizeRows = (): HTMLElement[] => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.hudSizeLabel;
  const size = document.createElement("select");
  size.id = "settings-hud-size";
  size.className = "account-settings__select";
  for (const value of HUD_SIZES) {
    const option = document.createElement("option");
    option.value = String(value);
    option.textContent = `${value}%`;
    size.append(option);
  }
  size.value = String(savedHudSize());
  row.append(words, size);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-hud-size-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.hudSizeHint;
  size.setAttribute("aria-describedby", hint.id);
  size.addEventListener("change", () => {
    const saved = setHudSize(Number(size.value) as HudSize);
    hint.textContent = saved ? SETTINGS_TEXT.hudSizeHint : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
  });
  return [row, hint];
};

/** The yard's view buttons (owner, 20 Dec 2026): off until turned on, shown at once (`ui/yard/ViewButtons.ts`). */
const viewButtonRows = (): HTMLElement[] => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "settings-view-buttons";
  box.checked = viewButtonsOn();
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.viewButtonsLabel;
  row.append(box, words);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-view-buttons-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.viewButtonsHint;
  box.setAttribute("aria-describedby", hint.id);
  box.addEventListener("change", () => {
    const saved = setViewButtons(box.checked);
    hint.textContent = saved ? SETTINGS_TEXT.viewButtonsHint : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
  });
  return [row, hint];
};

/** Music on its own (a player's request, 31 Oct 2026): the new yard tune or Flash's, whatever the Style. */
const musicRows = (): HTMLElement[] => {
  const row = document.createElement("label");
  row.className = "account-settings__toggle";
  const words = document.createElement("span");
  words.textContent = SETTINGS_TEXT.musicLabel;
  const music = document.createElement("select");
  music.id = "settings-music";
  music.className = "account-settings__select";
  for (const [value, text] of [
    ["style", SETTINGS_TEXT.musicStyle],
    ["new", SETTINGS_TEXT.musicNew],
    ["flash", SETTINGS_TEXT.musicFlash],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    music.append(option);
  }
  music.value = savedMusicChoice();
  row.append(words, music);
  const hint = document.createElement("p");
  hint.className = "field__hint";
  hint.id = "settings-music-hint";
  hint.setAttribute("aria-live", "polite");
  hint.textContent = SETTINGS_TEXT.musicHint;
  music.setAttribute("aria-describedby", hint.id);
  music.addEventListener("change", () => {
    const saved = saveMusicChoice(music.value as MusicChoice);
    if (saved) reportLook();
    hint.textContent = saved ? reloadWords(music.id) : SETTINGS_TEXT.lookFailed;
    hint.classList.toggle("field__hint--error", !saved);
  });
  return [row, hint];
};

/** Privacy: the two switches, then the blocked and the muted players, each with its undo button (friends WP9). */
const privacySection = (privacy: PrivacySettings): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = SETTINGS_TEXT.privacyTitle;
  section.append(
    heading,
    // The switch says "show", the server stores "hide".
    privacyToggle("settings-show-online", SETTINGS_TEXT.hideOnlineLabel, SETTINGS_TEXT.hideOnlineHint, !privacy.hideOnline, async (wanted) =>
      !(await setPrivacy({ hideOnline: !wanted })).hideOnline,
    ),
    privacyToggle("settings-friend-requests", SETTINGS_TEXT.friendRequestsLabel, SETTINGS_TEXT.friendRequestsHint, privacy.friendRequests, async (wanted) =>
      (await setPrivacy({ friendRequests: wanted })).friendRequests,
    ),
    playerListSection({
      id: "settings-blocked",
      title: SETTINGS_TEXT.blockedTitle,
      none: SETTINGS_TEXT.blockedNone,
      loadFailed: SETTINGS_TEXT.blockedLoadFailed,
      search: SETTINGS_TEXT.blockedSearch,
      action: SETTINGS_TEXT.unblock,
      ask: SETTINGS_TEXT.unblockAsk,
      actionFailed: SETTINGS_TEXT.unblockFailed,
      load: fetchBlocked,
      undo: unblockPlayer,
    }),
    playerListSection({
      id: "settings-muted",
      title: SETTINGS_TEXT.mutedTitle,
      none: SETTINGS_TEXT.mutedNone,
      loadFailed: SETTINGS_TEXT.mutedLoadFailed,
      search: SETTINGS_TEXT.mutedSearch,
      action: SETTINGS_TEXT.unmute,
      ask: SETTINGS_TEXT.unmuteAsk,
      actionFailed: SETTINGS_TEXT.unmuteFailed,
      load: fetchMuted,
      // The server forgets the mute even with World chat off; an open chat
      // box is told too, so their lines come back at once.
      undo: async (userid) => {
        await unmutePlayer(userid);
        worldChat.unmute(userid);
      },
    }),
  );
  return section;
};

/**
 * One list of players with an undo button each: the blocked, or the muted in
 * chat. Built like the country list (owner, 6 Nov 2026): a search box over a
 * box of about five rows that scrolls inside, so a long list never stretches
 * the window, and each undo asks first on its row.
 */
interface PlayerList {
  readonly id: string;
  readonly title: string;
  readonly none: string;
  readonly loadFailed: string;
  readonly search: string;
  readonly action: string;
  readonly ask: (name: string) => string;
  readonly actionFailed: string;
  readonly load: () => Promise<BlockedPlayer[]>;
  readonly undo: (userid: number) => Promise<void>;
}

const playerListSection = (kind: PlayerList): HTMLElement => {
  const section = document.createElement("div");
  section.className = "account-settings__section";
  const heading = document.createElement("h3");
  heading.className = "account-settings__heading";
  heading.textContent = kind.title;

  const box = document.createElement("div");
  box.className = "country-picker account-settings__players";
  box.hidden = true;
  const search = document.createElement("input");
  search.type = "search";
  search.id = `${kind.id}-search`;
  search.className = "field__input country-picker__search";
  search.placeholder = `\u{1F50D} ${kind.search}`;
  search.setAttribute("aria-label", kind.search);
  search.autocomplete = "off";
  search.disabled = true;
  const list = document.createElement("ul");
  list.className = "country-picker__list account-settings__player-list";
  list.id = kind.id;
  list.setAttribute("aria-label", kind.title);
  const noMatch = document.createElement("li");
  noMatch.className = "country-picker__none";
  noMatch.textContent = SETTINGS_TEXT.noMatch;
  box.append(search, list);

  const note = document.createElement("p");
  note.className = "field__hint";
  note.setAttribute("aria-live", "polite");
  note.textContent = "Loading…";
  section.append(heading, box, note);

  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(".account-settings__blocked-row")];
  /** Shows the rows whose name holds the search text, and "No match." when none does. */
  const filter = (): void => {
    const query = search.value.trim().toLowerCase();
    let shown = 0;
    for (const row of rows()) {
      const match = (row.dataset["name"] ?? "").includes(query);
      row.hidden = !match;
      if (match) shown++;
    }
    if (shown === 0) list.append(noMatch);
    else noMatch.remove();
  };
  /** With nobody left, the search and the box go and the "none" line shows. */
  const settle = (): void => {
    const empty = rows().length === 0;
    box.hidden = empty;
    search.disabled = empty;
    if (empty) {
      search.value = "";
      noMatch.remove();
      note.classList.remove("field__hint--error");
      note.textContent = kind.none;
    } else {
      filter();
    }
  };
  search.addEventListener("input", filter);

  const fail = (message: string): void => {
    note.textContent = message;
    note.classList.add("field__hint--error");
  };
  const done = (row: HTMLElement): void => {
    row.remove();
    note.classList.remove("field__hint--error");
    note.textContent = "";
    settle();
  };

  kind.load().then(
    (players) => {
      list.replaceChildren(...players.map((player) => playerRow(kind, player, done, fail)));
      note.classList.remove("field__hint--error");
      note.textContent = "";
      settle();
    },
    () => fail(kind.loadFailed),
  );
  return section;
};

/** A row: the name and the undo button, which first asks ("Unmute <name>?") on the row. */
const playerRow = (
  kind: PlayerList,
  player: BlockedPlayer,
  done: (row: HTMLElement) => void,
  fail: (message: string) => void,
): HTMLElement => {
  const row = document.createElement("li");
  row.className = "account-settings__blocked-row";
  row.dataset["userid"] = String(player.userid);
  row.dataset["name"] = player.username.toLowerCase();
  const name = document.createElement("span");
  name.className = "account-settings__player-name";
  name.textContent = player.username;

  const askButton = document.createElement("button");
  askButton.type = "button";
  askButton.className = "btn btn--ghost block-button__ask";
  askButton.textContent = kind.action;

  const confirm = document.createElement("span");
  confirm.className = "block-button__confirm";
  confirm.hidden = true;
  const question = document.createElement("span");
  question.className = "block-button__question";
  question.textContent = kind.ask(player.username);
  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "btn btn--primary block-button__yes";
  yes.textContent = SETTINGS_TEXT.confirm;
  const no = document.createElement("button");
  no.type = "button";
  no.className = "btn btn--outline block-button__no";
  no.textContent = SETTINGS_TEXT.cancel;
  // Confirm and Cancel stay together: on a phone the question takes its own
  // line and the pair sits under it (owner, 6 Nov 2026).
  const choices = document.createElement("span");
  choices.className = "account-settings__choices";
  choices.append(yes, no);
  confirm.append(question, choices);

  const asking = (on: boolean): void => {
    name.hidden = on;
    askButton.hidden = on;
    confirm.hidden = !on;
    (on ? yes : askButton).focus();
  };
  askButton.addEventListener("click", () => asking(true));
  no.addEventListener("click", () => asking(false));
  yes.addEventListener("click", () => {
    yes.disabled = true;
    no.disabled = true;
    kind.undo(player.userid).then(
      () => done(row),
      () => {
        yes.disabled = false;
        no.disabled = false;
        asking(false);
        fail(kind.actionFailed);
      },
    );
  });

  row.append(name, askButton, confirm);
  return row;
};
