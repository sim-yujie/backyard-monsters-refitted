import type { RaidPreference, RaidResult } from "@/api/raid";
import type { RaidAftermathView } from "@/game/raid/raidAftermath";
import {
  ALERT_TITLE,
  FREQUENCY_CHOICES,
  POOR_DEFENCE,
  READY_NOW,
  SPOTTED_TITLE,
  alertMonsters,
  frequencyTitle,
  anyStolen,
  goodDefenceText,
  healthText,
  raidTribe,
  raiderCount,
  tribeTitle,
} from "@/game/raid/raidText";
import { raidCountdownText, type RaidBusy, type RaidStage, type RaidYardView } from "@/game/raid/raidYardFlow";
import {
  FROSTMAW,
  FROSTMAW_LORE,
  FROST_TRIBE,
  FROST_GOOD_DEFENCE,
  FROST_MYSTERY_GOOD_DEFENCE,
  FROST_PRIZE_WHERE,
  frostPrizeName,
  FROST_THREAT_HINT,
  MYSTERY,
  MYSTERY_LEAD,
  REVEAL_BUTTON,
  REVEAL_KICKER,
  REVEAL_TITLE,
  SHAMAN_EYES,
  championSilhouetteArt,
  frostmawPicture,
  hidesFrostmaw,
  isFrostRaid,
  isMystery,
  raidTribeTitle,
  silhouetteArt,
  type FrostAware,
} from "@/game/raid/frostRaid";
import { isTrapResult, trapLetter } from "@/game/raid/trapLetters";
import { hasSkin } from "@/game/attack/monsterSkins";
import { setFrostSnow } from "@/game/raid/frostSnow";
import { CHRISTMAS_GIFT_TYPE, GIFT_TRIBE } from "@/game/gift/christmasGift";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import { versionedArt } from "@/game/yard/retryLoad";
import { championNameOfType } from "@/game/combat/rules";
import { championCrop, championPortrait, monsterPortrait, showPortrait } from "@/game/portraits";
import { alarmPulse } from "@/ui/alarmPulse";
import { gameIcon } from "@/ui/gameIcon";
import { formatAmount } from "@/ui/format";
import { Popup } from "@/ui/Popup";
import { RESOURCE_KEYS, resourceAmount } from "@/ui/resourceIcon";
import "@/ui/styles/raid.css";
import "@/ui/trojan/trojanLetter.css";
import "@/ui/styles/trap-letter.css";
import "@/ui/styles/frost-raid.css";
import "@/ui/styles/inferno-raid.css";
import "@/ui/styles/kit-modes.css";
import "@/ui/styles/kit-notices.css";
import "@/ui/styles/kit-bars.css";
import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import {
  INFERNO_ALERT_TITLE,
  INFERNO_FREQUENCY_QUESTION,
  INFERNO_GOOD_DEFENCE,
  INFERNO_LOCK_LINE,
  INFERNO_LOCK_TITLE,
  INFERNO_POOR_DEFENCE,
  INFERNO_RAID_TRIBE,
  INFERNO_SPOTTED_TITLE,
  INFERNO_STOLEN_LABEL,
  MOLOCH,
  infernoLead,
  isInfernoRaid,
} from "@/game/raid/infernoRaid";
import { PIT_RAID_LOST, PIT_RAID_RULE, PIT_RAID_TITLE, PIT_RAID_WON, pitRaidLead } from "@/game/inferno/pitText";
import { showWaveResult } from "@/ui/waves/WaveScreens";
import { artUrl } from "../../artUrl";

/**
 * The raid's screens on the own yard (issue #226 WP4,
 * `docs/design/wild-raids.md` §4.3): the WILD MONSTER ALERT, the top bar's
 * "WILD MONSTERS SPOTTED!", the lock while a raid is fought elsewhere, and,
 * after a fight, the result and the frequency popups. The pictures are
 * Flash's own: the tribe's splash and the monsters' portraits.
 */

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

/** The tribe's splash art. */
const splash = (tribe: string, className: string): HTMLImageElement => {
  const image = element("img", className);
  // The Frost Shaman in the look's own painting, as the reveal shows him (neon r1).
  image.src = tribe === FROST_TRIBE ? frostmawPicture() : raidTribe(tribe).splash;
  image.alt = tribe === FROST_TRIBE ? FROSTMAW : tribe === INFERNO_RAID_TRIBE ? MOLOCH : tribeTitle(tribe);
  image.decoding = "async";
  return image;
};

/** The whole horse: its body with the head and mouth cell drawn on (made from `top` + `anim` cell 0). */
export const HORSE_PICTURE = artUrl("/assets/buildings/trojanhorse/whole.1.png");

/**
 * The horse as it stands in the yard: its body with the head and mouth over
 * it. `top` alone has no mouth and the raw `anim` strip is two cut-out frames
 * (owner, 15 Nov), so `whole.1.png` is the two put together.
 */
export const horsePicture = (): string => versionedArt(HORSE_PICTURE);

/**
 * The result popup's picture: a tribe's splash, as Flash's good-defence popup
 * showed it (`ATTACK.as` `tribe.splash`), or the horse itself for a landed
 * Trojan Horse fight (`tribe: "wild"`, issue #327,
 * `docs/design/trojan-horse.md` §6), which names "the wild monsters", never
 * a tribe.
 */
const resultPicture = ({ tribe, defended }: RaidResult, className: string): HTMLImageElement => {
  if (tribe !== TROJAN_TRIBE && tribe !== GIFT_TRIBE) return splash(tribe, className);
  const image = element("img", className);
  // The Christmas present (beta 13) shows who was in it, or itself torn open to a yard that did not like it.
  const torn = defended ? undefined : resolveArt(CHRISTMAS_GIFT_TYPE, 1, ArtState.DESTROYED)?.top.url;
  const present = torn ? artUrl(torn) : artUrl("/assets/monsters/C1-150.png");
  image.src = tribe === GIFT_TRIBE ? versionedArt(present) : horsePicture();
  image.alt = tribe !== GIFT_TRIBE ? "The wild monsters" : torn ? "The present, torn open" : "Pokey";
  image.decoding = "async";
  return image;
};

/* ── Frostmaw's mystery (beta 10) ──────────────────────────────────────── */

/**
 * A monster as a black silhouette with an icy rim (neon's direction A): its
 * transparent picture drawn black, on a cool backlight, so the card reads as
 * hidden on purpose, never as a picture that failed.
 */
const silhouette = (src: string, className: string): HTMLElement => {
  const box = element("span", `${className} raid-alert__silhouette`);
  const picture = element("img", "raid-alert__silhouette-picture");
  picture.alt = "";
  picture.decoding = "async";
  picture.src = src;
  box.append(picture);
  return box;
};

/**
 * The Frost Shaman's silhouette for the mystery's splash, his two eyes still
 * lit: on the alert, and on the result and frequency popups of the Christmas
 * chain's steps 3 and 4 (`hidesFrostmaw`, owner 10 Dec 2026).
 */
const shamanSilhouette = (className = "raid-alert__splash"): HTMLElement => {
  const box = element("span", `${className} raid-alert__shaman`);
  // The frame is the picture's own shape, so the eyes sit on its face.
  const frame = element("span", "raid-alert__shaman-frame");
  const picture = element("img", "raid-alert__shaman-picture");
  picture.src = raidTribe("Frost").splash;
  picture.alt = "An unknown tribe";
  picture.decoding = "async";
  frame.append(picture);
  for (const eye of SHAMAN_EYES) {
    const glint = element("span", "raid-alert__eye");
    glint.style.left = `${(eye.x * 100).toFixed(2)}%`;
    glint.style.top = `${(eye.y * 100).toFixed(2)}%`;
    glint.setAttribute("aria-hidden", "true");
    frame.append(glint);
  }
  box.append(frame);
  return box;
};

/* ── The alert ─────────────────────────────────────────────────────────── */

export interface RaidAlertActions {
  readonly onEngage: () => void;
  readonly onPrepare: () => void;
}

/**
 * The WILD MONSTER ALERT (`AIATTACKPOPUP.as`): the tribe, up to three of its
 * monster types, the time left, and "Engage now" or "Prepare defences".
 * Neither Escape nor the scrim closes it (D6): the player must answer. Its
 * border pulses with the alarm glow while it is up.
 */
/** What the alert shows of a raid: its tribe and army, and beta 10's threat, sides and champion. */
export interface RaidAlertRaid {
  readonly id: string;
  readonly tribe: string;
  readonly monsters: Readonly<Record<string, number>>;
  readonly threat?: number;
  readonly sides?: number;
  readonly champion?: { readonly t: number; readonly l: number };
  /** One of Frostmaw's frost raids (beta 10, `game/raid/frostRaid.ts`). */
  readonly frost?: true;
  /** A frost raid the player has not met Frostmaw in yet: names, counts and pictures hidden. */
  readonly mystery?: true;
  /** Moloch's raid on the Inferno yard (beta 11): the ember-tinted alert. */
  readonly inferno?: true;
  /** The Cinder Pit raid (beta 12): his title and the 90% rule. */
  readonly pit?: true;
}

/** The threat pill's tier: amber up to 7, red from 8 (3 sides and Zafreetis; the champion from 10), pulsing red from 15. */
export const threatTier = (threat: number): "warn" | "danger" | "extreme" =>
  threat >= 15 ? "extreme" : threat >= 8 ? "danger" : "warn";

/** What the threat pill's hint says (beta 10, `docs/design/wild-raids.md` "Beta 10 threat"). */
export const THREAT_HINT = "+1 Threat after a 90%+ defence, −1 below 90%.";

/** A champion's name from the stat table (Krampus too, B10-29), or `G<t>`. */
const championName = (t: number): string => championNameOfType(t);

/**
 * The champion's portrait for its card: the Champion Cage's picture
 * (painted, or the original with the Classic look on), cropped to the
 * creature. The whole frame left a level-1 Fomor a speck that read as a
 * battle sprite (owner, 27 Nov 2026).
 */
const championArt = (t: number, level: number): HTMLElement => {
  const id = `G${t}`;
  const box = element("span", "raid-alert__portrait raid-alert__art");
  const picture = element("img", "raid-alert__art-picture");
  picture.alt = "";
  picture.decoding = "async";
  showPortrait(picture, championPortrait(id, level, "card"));
  const crop = championCrop(id, level);
  if (crop) {
    box.style.setProperty("--crop-size", `${crop.size}%`);
    box.style.setProperty("--crop-x", `${crop.x}%`);
    box.style.setProperty("--crop-y", `${crop.y}%`);
  }
  box.append(picture);
  return box;
};

/**
 * The WILD MONSTER ALERT (`AIATTACKPOPUP.as`): the tribe, up to three of its
 * monster types, the time left, and "Engage now" or "Prepare defences".
 * Neither Escape nor the scrim closes it (D6): the player must answer. Its
 * border pulses with the alarm glow while it is up.
 *
 * Beta 10 (owner 27 Nov 2026; neon's direction 1 and three critique
 * rounds): under the header a row of pills, "[claw] Threat 7 (?)",
 * "[swords] 3 sides" and "[hourglass] 4:25", the first two only when there is
 * something to say (threat 1+, 2+ sides); the threat pill floats a one-line
 * hint under the row. A raid with a champion leads its card row with the
 * champion's card, framed in gold with a CHAMPION tag and an "Lv N" chip;
 * "+N more" under the cards counts the raiders they leave out.
 */
export class RaidAlert {
  readonly popup: Popup;
  private readonly eta: HTMLElement;
  private readonly engage: HTMLButtonElement;
  private readonly prepare: HTMLButtonElement;
  readonly raidId: string;

  constructor(raid: RaidAlertRaid, actions: RaidAlertActions) {
    this.raidId = raid.id;
    // Frostmaw's frost raid (beta 10): an icy alert; the mystery hides every name and count.
    const frost = isFrostRaid(raid);
    const mystery = isMystery(raid);
    // Moloch's raid on the Inferno yard (beta 11, neon's direction 1): the same alert, ember-tinted.
    const inferno = isInfernoRaid(raid);
    // The Cinder Pit raid (beta 12): his own title, and what holding it wins.
    const pit = raid.pit === true;
    this.popup = new Popup({
      title: pit ? PIT_RAID_TITLE : inferno ? INFERNO_ALERT_TITLE : ALERT_TITLE,
      // The junkyard kit (window roll-out batch 5): the patchwork inside the frame, the raid family's class.
      className: [
        "raid-alert",
        "kit",
        "win-raid",
        ...(raid.champion ? ["raid-alert--champion"] : []),
        ...(frost ? ["raid-alert--frost"] : []),
        ...(mystery ? ["raid-alert--mystery"] : []),
        ...(inferno ? ["raid-alert--inferno"] : []),
      ].join(" "),
      dismissable: false,
    });
    const glow = alarmPulse(this.popup);
    if (frost) glow.classList.add("alarm-pulse--frost");
    if (inferno) glow.classList.add("alarm-pulse--inferno");

    const head = element("div", "raid-alert__head");
    const words = element("div", "raid-alert__words");
    const coming = raiderCount(raid.monsters) + (raid.champion ? 1 : 0);
    words.append(
      element("p", "raid-alert__tribe", raidTribeTitle(raid)),
      element(
        "p",
        "raid-alert__lead",
        mystery ? MYSTERY_LEAD : pit ? pitRaidLead(coming) : inferno ? infernoLead(coming) : `${coming} wild monsters are coming for your yard!`,
      ),
    );
    if (pit) words.append(element("p", "raid-alert__rule", PIT_RAID_RULE));

    head.append(mystery ? shamanSilhouette() : splash(raid.tribe, "raid-alert__splash"), words);

    // Beta 10: threat, sides and the time left in one full-width row (neon r1).
    const stats = element("div", "raid-alert__stats");
    const threat = raid.threat ?? 0;
    // A frost raid neither raises nor lowers the threat (owner, 29 Nov 2026).
    const threatHint = frost ? FROST_THREAT_HINT : THREAT_HINT;
    if (threat > 0) {
      const pill = element("button", `raid-alert__pill kit-pill raid-alert__threat raid-alert__threat--${threatTier(threat)}`);
      pill.type = "button";
      pill.append(
        gameIcon("damage", { size: 24, decorative: true }),
        element("span", "", `Threat ${threat}`),
        // "i", not "?", beside the mystery's wall of "???" (neon r1).
        element("span", "raid-alert__info", mystery ? "i" : "?"),
      );
      pill.title = threatHint;
      pill.setAttribute("aria-label", `Threat ${threat}: what is this?`);
      const hint = element("p", "raid-alert__hint", threatHint);
      hint.hidden = true;
      hint.id = `raid-threat-hint-${raid.id}`;
      hint.setAttribute("role", "note");
      pill.setAttribute("aria-expanded", "false");
      pill.setAttribute("aria-controls", hint.id);
      pill.addEventListener("click", () => {
        hint.hidden = !hint.hidden;
        pill.setAttribute("aria-expanded", String(!hint.hidden));
      });
      stats.append(pill, hint);
    }
    if ((raid.sides ?? 1) > 1) {
      const sides = element("span", "raid-alert__pill kit-pill raid-alert__sides");
      sides.append(gameIcon("swords", { size: 24, decorative: true }), element("span", "", `${raid.sides} sides`));
      sides.title = `They come in from ${raid.sides} sides.`;
      stats.append(sides);
    }
    const eta = element("span", "raid-alert__pill kit-pill raid-alert__eta");
    eta.title = "They arrive when this runs out.";
    eta.append(gameIcon("time", { size: 24, label: "Arrives in" }));
    this.eta = element("span", "raid-alert__eta-time");
    this.eta.setAttribute("role", "timer");
    eta.append(this.eta);
    stats.append(eta);

    const list = element("ul", "raid-alert__monsters");
    list.setAttribute("aria-label", "Monsters in the attack");
    if (raid.champion) {
      list.classList.add("raid-alert__monsters--champion");
      const { t, l } = raid.champion;
      const item = element("li", "raid-alert__monster kit-mcard kit-mcard--on raid-alert__champion");
      item.append(
        element("span", "raid-alert__tag kit-badge", "Champion"),
        mystery ? silhouette(championSilhouetteArt(t, l), "raid-alert__portrait raid-alert__art") : championArt(t, l),
        element("span", "raid-alert__name kit-mcard__name", mystery ? MYSTERY : championName(t)),
        // The level shows even in the mystery (owner, 30 Nov 2026): only who it is stays hidden.
        element("span", "raid-alert__count kit-mcard__count raid-alert__level", `Lv ${l}`),
      );
      item.title = mystery
        ? `A level ${l} champion leads the raid.`
        : `The tribe's champion ${championName(t)}, level ${l}, leads the raid.`;
      list.append(item);
    }
    const shown = alertMonsters(raid.monsters);
    for (const monster of shown) {
      const item = element("li", "raid-alert__monster kit-mcard");
      if (mystery) {
        item.append(
          silhouette(silhouetteArt(monster.id), "raid-alert__portrait"),
          element("span", "raid-alert__name kit-mcard__name", MYSTERY),
          element("span", "raid-alert__count kit-mcard__count", `×${MYSTERY}`),
        );
        list.append(item);
        continue;
      }
      const picture = element("img", "raid-alert__portrait");
      picture.alt = "";
      if (frost) {
        // An open frost raid: each monster's card in the look in use, in its frost look where it has one.
        showPortrait(picture, monsterPortrait(monster.id, "card", hasSkin(monster.id, "frost") ? "frost" : undefined));
      } else if (inferno) {
        // Moloch's monsters in the look in use: the painted card on Modern, Flash's portrait on Classic (neon r1).
        showPortrait(picture, monsterPortrait(monster.id, "card"));
      } else {
        picture.src = monster.picture;
        picture.addEventListener("error", () => (picture.src = monster.fallback), { once: true });
      }
      item.append(
        picture,
        element("span", "raid-alert__name kit-mcard__name", monster.name),
        element("span", "raid-alert__count kit-mcard__count", `×${monster.count}`),
      );
      list.append(item);
    }
    // The types the cards leave out, so the cards add up to the headline (neon r1).
    const more = raiderCount(raid.monsters) - shown.reduce((sum, monster) => sum + monster.count, 0);
    const moreLine = more > 0 ? element("p", "raid-alert__more kit-line", `+${mystery ? MYSTERY : more} more`) : null;

    // The answers on the kit's wooden board.
    const buttons = element("div", "raid-alert__actions kit-foot");
    this.prepare = button("Prepare defences", "btn btn--ghost raid-alert__prepare", actions.onPrepare);
    this.prepare.title = "Get ready: they arrive when the countdown runs out.";
    this.engage = button("Engage now", "btn btn--primary raid-alert__engage", actions.onEngage);
    this.engage.title = "Bring the attack on now.";
    buttons.append(this.prepare, this.engage);

    this.popup.setContent(head, stats, list, ...(moreLine ? [moreLine] : []), buttons);
  }

  mount(host: HTMLElement): this {
    this.popup.mount(host);
    return this;
  }

  update(secondsLeft: number, busy: RaidBusy): void {
    this.eta.textContent = raidCountdownText(secondsLeft);
    this.engage.disabled = busy !== null;
    this.prepare.disabled = busy !== null;
    this.engage.textContent = busy === "engage" ? "Engaging…" : "Engage now";
  }

  close(): void {
    this.popup.close();
  }
}

/* ── The top bar ───────────────────────────────────────────────────────── */

/** What the top bar says under its title. */
export const spottedLine = (stage: RaidStage): string => {
  if (stage.kind === "spotted") return `They attack in ${raidCountdownText(stage.secondsLeft)}`;
  if (stage.kind === "due") {
    return stage.planner ? "They attack as soon as you close the Yard Planner." : "Here they come!";
  }
  return "";
};

/**
 * "WILD MONSTERS SPOTTED!" (`WMATTACK.as:307-324`): the countdown to the
 * fight after "Prepare defences", with Flash's "I'm Ready Now".
 */
export class RaidBar {
  readonly element: HTMLElement;
  private readonly line: HTMLElement;
  private readonly ready: HTMLButtonElement;

  constructor(onReady: () => void, inferno = false) {
    // The kit's framed patchwork plate, as the raid alert (kit-bars.css).
    this.element = element("section", inferno ? "raid-bar raid-bar--inferno kit win-raid-bar kit-bg--a" : "raid-bar kit win-raid-bar kit-bg--a");
    this.element.setAttribute("role", "status");
    const words = element("div", "raid-bar__words");
    this.line = element("p", "raid-bar__line");
    words.append(element("p", "raid-bar__title", inferno ? INFERNO_SPOTTED_TITLE : SPOTTED_TITLE), this.line);
    this.ready = button(READY_NOW, "btn btn--primary raid-bar__ready", onReady);
    this.element.append(words, this.ready);
  }

  update(stage: RaidStage, busy: RaidBusy): void {
    // The countdown as the alert's hourglass and time (owner, 18 Dec 2026: graphics over text); the words on hover.
    const words = spottedLine(stage);
    if (stage.kind === "spotted") {
      const time = element("span", "raid-bar__time", raidCountdownText(stage.secondsLeft));
      time.setAttribute("role", "timer");
      this.line.replaceChildren(gameIcon("time", { size: 24, label: "They attack in" }), " ", time);
      this.line.title = words;
    } else {
      this.line.textContent = words;
      this.line.removeAttribute("title");
    }
    this.ready.hidden = stage.kind !== "spotted";
    this.ready.disabled = busy !== null;
  }
}

/* ── The lock ──────────────────────────────────────────────────────────── */

/**
 * The yard while the server says a raid is being fought on it and this
 * screen is not playing it (another tab, or a lost fight): every yard action
 * is refused until it is over, so nothing is offered. The map stays open.
 */
export class RaidLock {
  readonly element: HTMLElement;

  constructor(raid: FrostAware, onMap: () => void) {
    const inferno = isInfernoRaid(raid);
    this.element = element("div", inferno ? "yard-attack-lock raid-lock raid-lock--inferno" : "yard-attack-lock raid-lock");
    // `kit`: the junkyard kit card of the own yard's under-attack lock
    // (kit-notices.css; window roll-out batch 10): swords and the title, one
    // short line, Open the map as the silver button on the wooden board.
    const banner = element("section", "yard-attack-lock__banner kit");
    banner.setAttribute("role", "alert");
    const actions = element("div", "yard-attack-lock__actions");
    actions.append(button("Open the map", "btn btn--ghost yard-attack-lock__map", onMap));
    const head = element("div", "yard-attack-lock__head");
    head.append(
      gameIcon("swords", { size: 32, decorative: true, className: "yard-attack-lock__icon" }),
      element(
        "h2",
        "yard-attack-lock__title",
        inferno
          ? INFERNO_LOCK_TITLE
          : raid.tribe === "wave"
            ? "An invasion wave is attacking your yard!"
            : `The ${raidTribeTitle(raid)} is raiding your yard!`,
      ),
    );
    banner.append(
      head,
      element("p", "yard-attack-lock__hint", inferno ? INFERNO_LOCK_LINE : "Your yard opens again when the raid is over."),
      actions,
    );
    this.element.append(banner);
  }
}

/* ── The stage on screen ───────────────────────────────────────────────── */

export interface RaidYardUiOptions {
  /** The overlay's modal layer: the alert and the lock. */
  readonly modal: HTMLElement;
  /** The overlay's content layer: the top bar. */
  readonly content: HTMLElement;
  readonly onEngage: () => void;
  readonly onPrepare: () => void;
  readonly onMap: () => void;
  /** A short line in the yard's notices. */
  readonly notice: (message: string) => void;
}

/** Draws a {@link RaidStage}: one of the alert, the top bar or the lock, or nothing. */
export class RaidYardUi implements RaidYardView {
  private alert: RaidAlert | null = null;
  private bar: RaidBar | null = null;
  private lock: RaidLock | null = null;

  constructor(private readonly options: RaidYardUiOptions) {}

  render(stage: RaidStage, busy: RaidBusy): void {
    if (stage.kind === "alert") {
      if (this.alert && this.alert.raidId !== stage.raid.id) this.closeAlert();
      this.alert ??= new RaidAlert(stage.raid, {
        onEngage: this.options.onEngage,
        onPrepare: this.options.onPrepare,
      }).mount(this.options.modal);
      this.alert.update(stage.secondsLeft, busy);
    } else {
      this.closeAlert();
    }

    if (stage.kind === "spotted" || stage.kind === "due") {
      if (!this.bar) {
        this.bar = new RaidBar(this.options.onEngage, isInfernoRaid(stage.raid));
        this.options.content.append(this.bar.element);
      }
      this.bar.update(stage, busy);
    } else {
      this.bar?.element.remove();
      this.bar = null;
    }

    if (stage.kind === "locked") {
      if (!this.lock) {
        this.lock = new RaidLock(stage.raid, this.options.onMap);
        this.options.modal.append(this.lock.element);
      }
    } else {
      this.lock?.element.remove();
      this.lock = null;
    }
  }

  notice(message: string): void {
    this.options.notice(message);
  }

  destroy(): void {
    this.render({ kind: "none" }, null);
  }

  private closeAlert(): void {
    this.alert?.close();
    this.alert = null;
  }
}

/* ── After the fight ───────────────────────────────────────────────────── */

/** Repair now (`FIX`) as the result popup offers it, or absent when nothing is damaged. */
export interface RaidRepairOffer {
  readonly price: number;
  /** Not enough Shiny, or another reason it cannot be bought; null when it can. */
  readonly blocked: string | null;
  /** Buys it; resolves with a refusal's message, or null once done. */
  readonly buy: () => Promise<string | null>;
}

/**
 * The yard's health after the fight: the kit's bar with "[heart] 93%" on it,
 * green from 90%, amber from 50%, red below (window layout rule 3: health is
 * one bar with its number on it).
 */
export const healthBar = (health: number): HTMLElement => {
  const value = Math.max(0, Math.min(1, health));
  const tone = value >= 0.9 ? "" : value >= 0.5 ? " kit-bar--warn" : " kit-bar--bad";
  const bar = element("div", `raid-result__health kit-bar${tone}`);
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", `Your yard held at ${healthText(health)}.`);
  bar.title = `Your yard held at ${healthText(health)}.`;
  const fill = element("span", "kit-bar__fill");
  fill.style.width = `${(value * 100).toFixed(1)}%`;
  const text = element("span", "kit-bar__text");
  text.append(gameIcon("health", { size: 24, decorative: true }), healthText(health));
  bar.append(fill, text);
  return bar;
};

/**
 * The winter trophy beating the Christmas chain's step 5 paid (neon r1): its
 * build picture, "+1 <name>", and where to find it, on a frosted banner.
 */
const prizeBanner = (type: number): HTMLElement => {
  const banner = element("div", "raid-result__prize kit-plate");
  const picture = document.createElement("img");
  picture.className = "raid-result__prize-picture";
  // The trophy's own yard art, transparent in both looks (Classic's build button is a white-backed JPEG, neon r2).
  const art = resolveArt(type, 1, ArtState.DEFAULT);
  picture.src = art ? artUrl(art.top.url) : buildPictureUrl(type, "main");
  picture.alt = "";
  const words = element("div", "raid-result__prize-words");
  words.append(element("strong", "raid-result__prize-name", `+1 ${frostPrizeName(type)}`), element("span", "raid-result__prize-where", FROST_PRIZE_WHERE));
  banner.append(picture, words);
  return banner;
};

/**
 * The result (`ATTACK.as:1006-1090`): "well defended" with the +10 Shiny it
 * paid, or the poor defence's lines with what the raiders took and Repair
 * now. Every damaged building is repairing already (D3).
 *
 * After a Trojan Horse's or a Christmas present's fight it is the sender's
 * closing letter (`trapLetters.ts`, beta 13), in the opening letters' window,
 * with the same facts under its words.
 */
export const raidResultPopup = (
  result: RaidResult,
  repair: RaidRepairOffer | null,
  onClose: () => void,
  playerName = "",
): Popup => {
  const letter = isTrapResult(result) ? trapLetter(result, playerName) : null;
  // Moloch's raid on the Inferno yard (beta 11): his words and the Inferno's resources.
  const inferno = isInfernoRaid(result);
  // The Christmas chain's steps 3 and 4 keep Frostmaw hidden, as their alerts did (owner, 10 Dec 2026).
  const mystery = hidesFrostmaw(result);
  const poor = inferno ? INFERNO_POOR_DEFENCE : POOR_DEFENCE;
  // The Cinder Pit raid (beta 12): whether the pit opened, and nothing stolen.
  const pit = result.pit;
  const popup = new Popup({
    title: letter ? letter.title : pit ? (pit.won ? PIT_RAID_WON.title : PIT_RAID_LOST.title) : result.defended ? "Yard defended!" : poor.title,
    className: `raid-result kit ${letter ? "trojan-letter trap-letter win-trojan" : "win-raid"} raid-result--${result.defended ? "good" : "poor"}${inferno ? " raid-result--inferno" : ""}${mystery ? " raid-result--mystery" : ""}`,
    onClose,
  });

  const head = element("div", "raid-result__head");
  // The sender's words on the dark plate the opening letters have (neon).
  const words = element("div", `raid-result__words${letter ? " trojan-letter__body" : ""}`);
  if (letter) {
    words.append(
      element("p", "trap-letter__dear", letter.dear),
      element("p", "trap-letter__lines", letter.lines),
      element("p", "trap-letter__signed", letter.signed),
    );
  } else if (pit) {
    words.append(element("p", "raid-result__lead", pit.won ? PIT_RAID_WON.line : PIT_RAID_LOST.line));
  } else if (result.defended) {
    words.append(
      element(
        "p",
        "raid-result__lead",
        inferno
          ? INFERNO_GOOD_DEFENCE
          : mystery
            ? FROST_MYSTERY_GOOD_DEFENCE
            : isFrostRaid(result)
              ? FROST_GOOD_DEFENCE
              : goodDefenceText(result.tribe),
      ),
    );
  } else {
    // The tribe's one line; Flash's advice sentence only on hover (owner, 18 Dec 2026: "too wordy").
    const lead = element("p", "raid-result__lead", poor.line);
    lead.title = poor.advice;
    words.append(lead);
  }
  // The yard's health as the kit's bar with its number on it, not a sentence (window layout rule 9).
  if (!letter) words.append(healthBar(result.health));
  head.append(mystery ? shamanSilhouette("raid-result__splash") : resultPicture(result, "raid-result__splash"), words);
  const parts: HTMLElement[] = [head];
  if (letter) {
    const verdict = element("div", "trap-letter__verdict");
    verdict.append(element("p", "trap-letter__verdict-line", letter.verdict), healthBar(result.health));
    parts.push(verdict);
  }

  // Beating the Christmas chain's step 5: the winter decoration, once ever (owner, 8 Dec 2026).
  if (result.decoration !== undefined) parts.push(prizeBanner(result.decoration));
  // What the fight paid and cost on one plate: gains green with a plus, losses red with a minus (owner, 28 Oct).
  // The words "Reward" and "The raiders took" only for a screen reader: the colour and sign say it.
  if (result.shiny > 0 || anyStolen(result)) {
    const purse = element("div", "raid-result__purse kit-plate");
    if (result.shiny > 0) {
      const reward = element("p", "raid-result__reward");
      reward.append(element("span", "u-visually-hidden", "Reward: "), resourceAmount("shiny", result.shiny, { change: "gain" }));
      purse.append(reward);
    }
    if (anyStolen(result)) {
      const stolen = element("div", "raid-result__stolen");
      const list = element("span", "res-list");
      for (const key of RESOURCE_KEYS) {
        if (result.stolen[key] > 0) {
          list.append(resourceAmount(key, result.stolen[key], { change: "loss", ...(inferno ? { realm: "inferno" as const } : {}) }));
        }
      }
      stolen.append(element("span", "raid-result__label u-visually-hidden", inferno ? INFERNO_STOLEN_LABEL : "The raiders took"), list);
      purse.append(stolen);
    }
    parts.push(purse);
  }
  // What is true now, as icons and numbers: buildings repairing, housed monsters lost.
  const facts: HTMLElement[] = [];
  const damaged = result.damaged.length;
  if (damaged > 0) {
    const fact = element("span", "raid-result__fact kit-figure");
    fact.append(gameIcon("tools", { size: 24, decorative: true }), `${damaged} repairing`);
    fact.title = `${damaged} damaged ${damaged === 1 ? "building is" : "buildings are"} repairing now.`;
    facts.push(fact);
  }
  if (result.housedLost > 0) {
    const fact = element("span", "raid-result__fact kit-figure raid-result__fact--lost");
    fact.append(gameIcon("lost", { size: 24, decorative: true }), `−${result.housedLost} housed`);
    // On the Inferno yard they fight from their Compounds, so they can die with every Compound standing.
    const how = result.inferno ? "lost defending your yard" : "lost with a fallen Housing";
    fact.title = `${result.housedLost} housed ${result.housedLost === 1 ? "monster was" : "monsters were"} ${how}.`;
    fact.setAttribute("aria-label", fact.title);
    facts.push(fact);
  }
  if (facts.length > 0) {
    const row = element("p", "raid-result__facts");
    row.append(...facts);
    parts.push(row);
  }

  const status = element("p", "raid-result__status");
  status.hidden = true;
  status.setAttribute("role", "status");
  const actions = element("div", "raid-result__actions kit-foot");
  if (repair && !result.defended) {
    const fix = element("button", "btn raid-result__repair");
    fix.type = "button";
    fix.append("Repair now ", resourceAmount("shiny", formatAmount(repair.price)));
    fix.title = repair.blocked ?? "Every damaged building back to full health at once.";
    fix.disabled = repair.blocked !== null;
    fix.addEventListener("click", () => {
      fix.disabled = true;
      void repair.buy().then((refused) => {
        if (refused === null) {
          popup.close();
          return;
        }
        status.hidden = false;
        status.textContent = refused;
        fix.disabled = false;
      });
    });
    actions.append(fix);
  }
  actions.append(button("OK", "btn btn--primary raid-result__ok", () => popup.close()));
  parts.push(status, actions);
  popup.setContent(...parts);
  return popup;
};

/**
 * Frostmaw revealed (beta 10, owner 29 Nov 2026; neon's direction A): after
 * the player's first frost raid, won or lost, before the result. The Frost
 * Shaman big, his name, a lore line, and that he leads Krampus at level 6;
 * one button on to the result. Side by side on a wide screen, stacked on a
 * phone held upright (raid.css).
 */
export const frostmawRevealPopup = (onClose: () => void): Popup => {
  // One way on, to the results: no X beside it (neon r1). Escape still goes on.
  const popup = new Popup({ title: REVEAL_TITLE, className: "frostmaw-reveal kit win-raid", onClose, closable: false, closeOnBackdrop: false });
  // The alert's icy glow, lit and still, so the reveal reads as the same raid (neon r1).
  alarmPulse(popup, { still: true }).classList.add("alarm-pulse--frost");
  const art = element("div", "frostmaw-reveal__art");
  const picture = element("img", "frostmaw-reveal__picture");
  picture.src = frostmawPicture();
  picture.alt = `${FROSTMAW}, the Frost Shaman`;
  picture.decoding = "async";
  art.append(picture);

  const words = element("div", "frostmaw-reveal__words");
  const name = element("h3", "frostmaw-reveal__name", FROSTMAW);
  words.append(
    element("p", "frostmaw-reveal__kicker", REVEAL_KICKER),
    name,
    element("p", "frostmaw-reveal__lore", FROSTMAW_LORE),
  );

  // Krampus at his side: the champion's own card picture, his name and level.
  const champion = element("div", "frostmaw-reveal__champion kit-plate");
  const icon = element("img", "frostmaw-reveal__champion-icon");
  icon.alt = "";
  icon.decoding = "async";
  showPortrait(icon, championPortrait("G6", 6, "icon"));
  const who = element("span", "frostmaw-reveal__champion-words");
  who.append(element("span", "frostmaw-reveal__champion-lead", "Champion"), element("strong", "", championName(6)));
  champion.append(icon, who, element("span", "frostmaw-reveal__level", "Lv 6"));
  champion.title = `${FROSTMAW} leads ${championName(6)}, a level 6 champion.`;
  words.append(champion);

  const actions = element("div", "frostmaw-reveal__actions kit-foot");
  actions.append(button(REVEAL_BUTTON, "btn btn--primary frostmaw-reveal__ok", () => popup.close()));
  popup.setContent(art, words, actions);
  return popup;
};

/**
 * The frequency popup (`ai_settings_*`): the tribe's taunt and Flash's three
 * answers. Closing it keeps the last choice. After the Christmas chain's
 * steps 3 and 4 (`mystery`) the Frost Shaman is still a silhouette.
 */
export const raidFrequencyPopup = (
  tribe: string,
  defended: boolean,
  onAnswer: (preference: RaidPreference | null) => void,
  mystery = false,
  /** The leaving words in place of the tribe's taunt (Frostmaw's chain steps 3-5, `frostmawLines.ts`). */
  taunt?: string,
): Popup => {
  let answered = false;
  const inferno = tribe === INFERNO_RAID_TRIBE;
  const popup = new Popup({
    title: frequencyTitle(defended),
    className: inferno ? "raid-frequency kit win-raid raid-frequency--inferno" : "raid-frequency kit win-raid",
    onClose: () => {
      if (!answered) onAnswer(null);
    },
  });
  const head = element("div", "raid-result__head");
  const words = element("div", "raid-result__words");
  words.append(
    element("p", "raid-frequency__taunt", `“${taunt ?? raidTribe(tribe).taunt}”`),
    element("p", "raid-result__advice", inferno ? INFERNO_FREQUENCY_QUESTION : "How often should the wild monsters come back?"),
  );
  head.append(mystery ? shamanSilhouette("raid-result__splash") : splash(tribe, "raid-result__splash"), words);
  const choices = element("div", "raid-frequency__choices");
  for (const choice of FREQUENCY_CHOICES) {
    const option = element("button", `btn raid-frequency__choice raid-frequency__choice--${choice.preference}`);
    option.type = "button";
    option.append(
      element("span", "raid-frequency__label", choice.label),
      element("span", "raid-frequency__hint", choice.hint),
    );
    option.addEventListener("click", () => {
      answered = true;
      onAnswer(choice.preference);
      popup.close();
    });
    choices.append(option);
  }
  popup.setContent(head, choices);
  return popup;
};

/** The aftermath's popups on a host (`runRaidAftermath`). */
export const raidAftermathView = (
  host: HTMLElement,
  repair: () => RaidRepairOffer | null,
  notice: (message: string) => void,
  /** A wave event's "Next wave" / "Retry" from its result (`plugins/waves.ts`); absent, none offered. */
  nextWave?: () => void,
  /** A totem won into storage: Build opens on it ("Place now"). */
  placeTotem?: (type: number) => void,
  /** The player's name, for a trap's closing letter. */
  playerName = "",
): RaidAftermathView => ({
  reveal: () =>
    new Promise<void>((resolve) => {
      frostmawRevealPopup(resolve).mount(host);
    }),
  thaw: () => setFrostSnow(false),
  result: (result) =>
    new Promise<void>((resolve) => {
      raidResultPopup(result, repair(), resolve, playerName).mount(host);
    }),
  wave: (result) => showWaveResult(host, result, { onNext: nextWave ?? null, onPlaceTotem: placeTotem ?? null }, { notice }),
  frequency: (tribe, defended, mystery, taunt) =>
    new Promise<RaidPreference | null>((resolve) => {
      raidFrequencyPopup(tribe, defended, resolve, mystery, taunt).mount(host);
    }),
  notice,
});
