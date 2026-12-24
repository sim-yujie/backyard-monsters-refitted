import type { RaidResult } from "@/api/raid";
import { waveName, type WaveResult, type WaveStatus } from "@/api/waves";
import { requestClearPick } from "@/game/events/clearPicks";
import { requestWaveCard } from "@/game/waves/waveFeed";
import { classicLook } from "@/game/classicLook";
import { monsterMovement } from "@/game/combat/rules";
import { isFlyingMovement } from "@/game/combat/rules/targeting";
import { startWaveWords, totemName, WAVE_LOST_CHIP, WAVE_SURRENDERED_LINE, waveArmy, waveTip } from "@/game/waves/waveText";
import { coinAmount, coinWords } from "@/ui/events/coinUi";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/waves.css";
import "@/ui/styles/kit-modes.css";
import { BRUKKARG_LOST, gloats } from "@/game/waves/brukkargLines";
import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { brukkargTalks, type BrukkargTalkDeps } from "./brukkargTalk";
import { harderMark } from "./harderMark";
import { totemImage } from "./waveArt";
import { artUrl } from "@/artUrl";

/**
 * The wave events' pop-ups (beta 10; neon's direction A): the wave's result,
 * won or lost, with "Next wave" or "Retry" at once and "Later"; the totem's
 * own moment when a wave raised it; and the surrender check.
 */

/** Waves at which the totem goes up (Flash's `isMajorWave`), for the progress track. */
export const TOTEM_WAVES: readonly number[] = [1, 10, 20, 30, 31, 32];

/**
 * Brukkarg War's waves have no totem: every 5 won opens the next Brukkarg
 * yard (server `BRUKWAR_WAVES_PER_YARD`), so its track marks those waves with
 * the yard they open (beta 12; it showed Wild Monster Invasion's totem waves).
 */
export const YARD_GATE_EVERY: Readonly<Record<string, number>> = { brukwar: 5 };

/**
 * The progress track: waves beaten of all of them, with the totem's six
 * marks, or for Brukkarg War the waves that open its yards. Shared by the
 * result pop-up and the Events card.
 */
export const waveTrack = (beaten: number, waves: number, totemType: number | null, firstBonusWave = waves - 1, event?: string): HTMLElement => {
  const main = Math.max(1, firstBonusWave - 1);
  // The bonus marks light up gold once the 30 main waves are won (neon r1: muted before).
  const track = el("div", `wave-track${beaten >= main ? " wave-track--bonus-open" : ""}`);
  track.setAttribute("role", "img");
  track.setAttribute("aria-label", `${beaten} of ${waves} waves beaten`);
  const bar = el("div", "wave-track__bar");
  const fill = el("div", "wave-track__fill");
  // The main waves fill 76% of the bar and each bonus wave its own step, so
  // the marks at 30, 31 and 32 stand apart.
  const bonusStep = waves > main ? 24 / (waves - main) : 0;
  const at = (wave: number): number => (waves > main ? (Math.min(wave, main) / main) * 76 + Math.max(0, wave - main) * bonusStep : (wave / main) * 100);
  fill.style.width = `${Math.min(100, at(beaten))}%`;
  bar.append(fill);
  const gateEvery = event ? YARD_GATE_EVERY[event] : undefined;
  if (gateEvery && totemType === null) {
    for (let wave = gateEvery, yard = 1; wave <= waves; wave += gateEvery, yard += 1) {
      const mark = el("span", `wave-track__mark wave-track__mark--gate${beaten >= wave ? " wave-track__mark--won" : ""}`);
      mark.style.left = `${at(wave)}%`;
      mark.title = `Wave ${wave}: opens yard ${yard}`;
      mark.append(gameIcon("townhall", { size: 16, decorative: true, className: "wave-track__gate" }), el("span", "wave-track__wave", String(wave)));
      bar.append(mark);
    }
  } else {
    for (const [index, wave] of TOTEM_WAVES.filter((one) => one <= waves).entries()) {
      const mark = el("span", `wave-track__mark${beaten >= wave ? " wave-track__mark--won" : ""}${wave > waves - 2 ? " wave-track__mark--bonus" : ""}`);
      mark.style.left = `${at(wave)}%`;
      mark.title = `Wave ${wave}: totem level ${index + 1}`;
      if (totemType !== null) mark.append(totemImage(totemType, index + 1, "wave-track__totem"));
      if (wave > main) mark.classList.add("wave-track__mark--bonus");
      mark.append(el("span", "wave-track__wave", wave > main ? `B${wave - main}` : String(wave)));
      bar.append(mark);
    }
  }
  // "7/30 won", then "Bonus 1/2".
  const count = beaten >= waves ? `${waves}/${waves} won` : beaten <= main ? `${beaten}/${main} won` : `Bonus ${beaten - main}/${waves - main}`;
  track.append(bar, el("span", "wave-track__count", count));
  return track;
};

export interface WaveResultActions {
  /** Calls the next wave (or retries this one) at once; null hides the button. */
  readonly onNext: (() => void) | null;
  /** A Brukkarg yard just opened: "View yards" opens the Events card on it. */
  readonly onViewYards?: (() => void) | null;
  /** Opens Build on the totem's tile, for a totem won into storage ("Place now"); absent, only OK. */
  readonly onPlaceTotem?: ((type: number) => void) | null;
}

/** A skinned second button ("Later", "Keep fighting"): the style's second plate. */
const laterButton = (words: string, className: string): HTMLButtonElement => {
  const button = el("button", `btn btn--outline ${className}`, words);
  button.type = "button";
  return button;
};

/**
 * The phone's pop-ups sit low, as sheets in thumb reach (`waves.css`), in the
 * junkyard kit (window roll-out batch 5): the waves family.
 */
const SHEET = "wave-sheet kit win-waves";

/**
 * The yard a won wave just opened (Brukkarg War: every 5th wave), or null.
 * Flash made this its own moment ("Your Time Has Come!" and Attack!); a plain
 * "Wave 5 beaten!" with "Start wave 6" taught players to walk past the yard.
 */
export const openedYard = (wave: Pick<WaveResult, "event" | "wave" | "beaten">): number | null => {
  const every = wave.event ? YARD_GATE_EVERY[wave.event] : undefined;
  if (!wave.beaten || !every || wave.wave % every !== 0) return null;
  return wave.wave / every;
};

export const YARD_OPEN_BUTTON = "View yards";

/** A fact as its painted icon and a short figure ("[wrench] 3 repairing"), the sentence on hover and for a screen reader. */
const factLine = (icon: GameIconName, figure: string, sentence: string): HTMLElement => {
  const line = el("p", "wave-result__fact kit-figure");
  line.append(gameIcon(icon, { size: 24, decorative: true }), el("span", "", figure));
  line.title = sentence;
  line.setAttribute("aria-label", sentence);
  return line;
};

/** What a wave needs left standing: more than this share of the yard. */
const WAVE_HOLD = 0.1;

/**
 * The yard left after a lost wave: the kit's bar, "[heart] 6%" on it, red,
 * with a notch at the 10% a wave needs (as the attack's damage bar marks its
 * win), so no "(need more than 10%)" sentence.
 */
const yardLeftBar = (health: number): HTMLElement => {
  const value = Math.max(0, Math.min(1, health));
  const percent = Math.round(value * 100);
  const bar = el("div", `wave-result__left kit-bar${value > WAVE_HOLD ? " kit-bar--warn" : " kit-bar--bad"}`);
  const sentence = `Yard left: ${percent}% (need more than ${WAVE_HOLD * 100}%)`;
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", sentence);
  bar.title = sentence;
  const fill = el("span", "kit-bar__fill");
  fill.style.width = `${percent}%`;
  const notch = el("span", "wave-result__notch");
  notch.style.left = `${WAVE_HOLD * 100}%`;
  const text = el("span", "kit-bar__text");
  text.append(gameIcon("health", { size: 24, decorative: true }), `${percent}%`);
  bar.append(fill, notch, text);
  return bar;
};

/** The wave's own result (`RaidResult.wave`); `onClose` runs whichever way it is closed. */
export const waveResultPopup = (result: RaidResult, actions: WaveResultActions, onClose: () => void): Popup => {
  const wave = result.wave as WaveResult;
  const name = waveName(wave.wave, wave.firstBonusWave);
  const won = wave.beaten;
  // A Brukkarg yard opened (astra, 13 Dec, direction A): the yard is the headline, "View yards" the action.
  const yard = actions.onViewYards ? openedYard(wave) : null;
  const popup = new Popup({
    title: yard !== null ? `Yard ${yard} is open!` : won ? `${name} beaten!` : `${name} lost`,
    className: `wave-result wave-result--${won ? "won" : "lost"}${yard !== null ? " wave-result--yard" : ""} ${SHEET}`,
    onClose,
  });
  const parts: HTMLElement[] = [];
  if (yard !== null) {
    const gate = el("p", "wave-result__gate kit-pill");
    gate.append(gameIcon("townhall", { size: 32, decorative: true, className: "wave-result__gate-icon" }), el("span", "wave-result__gate-words", `${name} beaten`));
    if (wave.glimmers > 0) {
      const coins = coinAmount(wave.glimmers, { change: "gain", size: 24 });
      coins.classList.add("wave-result__gate-coins");
      coins.setAttribute("aria-label", `${coinWords(wave.glimmers)} gained`);
      gate.append(coins);
    }
    parts.push(gate);
  }
  if (won) {
    if (wave.glimmers > 0 && yard === null) {
      const reward = el("p", "wave-result__reward");
      const coins = coinAmount(wave.glimmers, { change: "gain", size: 32 });
      coins.setAttribute("aria-label", `${coinWords(wave.glimmers)} gained`);
      reward.append(coins);
      parts.push(reward);
    }
    parts.push(waveTrack(wave.next === null ? wave.waves : wave.next - 1, wave.waves, wave.totemType ?? wave.totem?.type ?? null, wave.firstBonusWave, wave.event));
    if (result.damaged.length > 0) parts.push(factLine("tools", `${result.damaged.length} repairing`, "Damaged buildings are repairing."));
  } else {
    // The wrench and what is true now: repairs started, nothing taken.
    const chip = el("p", "wave-result__repair kit-pill");
    chip.append(gameIcon("tools", { size: 32, decorative: true, className: "wave-result__repair-icon" }), el("span", "", WAVE_LOST_CHIP));
    parts.push(chip);
    // The title says lost; only a surrender is news (owner, 18 Dec 2026: "too wordy").
    if (wave.surrendered) parts.push(el("p", "wave-result__note kit-line", WAVE_SURRENDERED_LINE));
    if (!wave.surrendered) {
      // The yard left as the kit's bar with its number on it, the 10% a wave needs as a notch.
      parts.push(yardLeftBar(result.health));
      const tip = waveTip(waveArmy(wave.run, wave.wave), (monster) => isFlyingMovement(monsterMovement(monster)));
      if (tip) {
        const tipLine = el("p", "wave-result__tip kit-plate");
        tipLine.append(el("span", "wave-result__tip-sign", "Tip"), el("span", "", tip));
        parts.push(tipLine);
      }
    }
  }
  if (result.housedLost > 0) {
    parts.push(
      factLine(
        "lost",
        `−${result.housedLost} housed`,
        `${result.housedLost} housed ${result.housedLost === 1 ? "monster was" : "monsters were"} lost with a fallen Housing.`,
      ),
    );
  }
  // Brukkarg on a lost normal wave: one line, no choice (after a harder one he has already talked).
  if (gloats(wave)) {
    const gloat = el("p", "wave-result__gloat");
    const face = el("img", "wave-result__gloat-face");
    face.src = brukkargPicture();
    face.alt = "Brukkarg";
    face.addEventListener("error", () => face.remove(), { once: true });
    gloat.append(face, el("span", "wave-result__gloat-words", BRUKKARG_LOST));
    parts.unshift(gloat);
  }
  if (wave.nextHarder && wave.next !== null) {
    const line = el("p", "wave-result__harder");
    line.append(harderMark(wave.next));
    parts.push(line);
  }
  const actionsRow = el("div", "wave-result__actions kit-foot");
  const later = laterButton("Later", "wave-result__later");
  later.addEventListener("click", () => popup.close());
  actionsRow.append(later);
  if (yard !== null) {
    const view = el("button", "btn btn--primary wave-result__view-yards");
    view.type = "button";
    view.append(gameIcon("townhall", { size: 24, decorative: true, className: "wave-start-icon" }), ` ${YARD_OPEN_BUTTON}`);
    view.addEventListener("click", () => {
      popup.close();
      actions.onViewYards?.();
    });
    actionsRow.append(view);
  } else if (actions.onNext && (won ? wave.next !== null : true)) {
    const next = el("button", "btn btn--primary wave-result__next");
    next.type = "button";
    const target = won ? wave.next! : wave.wave;
    next.append(gameIcon("swords", { size: 24, decorative: true, className: "wave-start-icon" }), ` ${won ? startWaveWords(target, wave.firstBonusWave) : "Retry"}`);
    next.addEventListener("click", () => {
      popup.close();
      actions.onNext?.();
    });
    actionsRow.append(next);
  }
  parts.push(actionsRow);
  popup.setContent(...parts);
  return popup;
};

/**
 * The totem's moment: its new picture in a gold glow, the wave that raised
 * it, and where it is; "Place now" opens Build on it when it went to storage.
 */
export const totemPopup = (
  totem: NonNullable<WaveResult["totem"]>,
  onClose: () => void,
  wave?: string,
  onPlace?: ((type: number) => void) | null,
): Popup => {
  const popup = new Popup({ title: totem.level === 1 ? "Totem won!" : "Totem upgraded!", className: `wave-totem ${SHEET}`, onClose });
  const stage = el("div", "wave-totem__stage");
  stage.append(totemImage(totem.type, totem.level, "wave-totem__art"));
  const where = el("p", "wave-totem__where kit-pill");
  where.append(
    gameIcon(totem.placed ? "townhall" : "gift", { size: 24, decorative: true, className: "wave-totem__where-icon" }),
    el("span", "", totem.placed ? "Upgraded on your yard" : "In storage"),
  );
  const row = el("div", "wave-result__actions kit-foot");
  if (!totem.placed && onPlace) {
    const later = laterButton("Later", "wave-totem__later");
    later.addEventListener("click", () => popup.close());
    const place = el("button", "btn btn--primary wave-totem__place", "Place now");
    place.type = "button";
    place.addEventListener("click", () => {
      popup.close();
      onPlace(totem.type);
    });
    row.append(later, place);
  } else {
    const ok = el("button", "btn btn--primary wave-totem__ok", "OK");
    ok.type = "button";
    ok.addEventListener("click", () => popup.close());
    row.append(ok);
  }
  popup.setContent(
    stage,
    el("p", "wave-totem__name", totemName(totem.level)),
    ...(wave ? [el("p", "wave-totem__milestone", `${wave} milestone`)] : []),
    where,
    row,
  );
  return popup;
};

/** The surrender check: resolves true to surrender, false to fight on. */
export const confirmSurrender = (host: HTMLElement, wave: string): Promise<boolean> =>
  new Promise((resolve) => {
    let answered = false;
    const popup = new Popup({
      title: "Surrender?",
      className: `wave-surrender ${SHEET}`,
      onClose: () => {
        if (!answered) resolve(false);
      },
    });
    const keep = laterButton("Keep fighting", "wave-surrender__keep");
    keep.addEventListener("click", () => popup.close());
    const give = el("button", "btn btn--danger wave-surrender__give");
    give.type = "button";
    give.append(gameIcon("retreat", { size: 24, decorative: true, className: "wave-start-icon" }), " Surrender");
    give.addEventListener("click", () => {
      answered = true;
      resolve(true);
      popup.close();
    });
    const row = el("div", "wave-result__actions kit-foot");
    row.append(keep, give);
    popup.setContent(el("p", "wave-result__lead kit-line", `${wave} counts as lost. Damage so far stays; repairs start.`), row);
    popup.mount(host);
  });

/**
 * Brukkarg's talk if he has one (`brukkargTalk.ts`), the result, then the
 * totem when it went up; resolves once all are closed.
 */
export const showWaveResult = async (host: HTMLElement, landed: RaidResult, actions: WaveResultActions, talk: BrukkargTalkDeps = {}): Promise<void> => {
  let result = landed;
  if (landed.wave) {
    const { nextHarder: _was, ...wave } = landed.wave;
    const harder = await brukkargTalks(host, landed.wave, talk);
    result = { ...landed, wave: { ...wave, ...(harder ? { nextHarder: true as const } : {}) } };
  }
  let next = false;
  let yards = false;
  await new Promise<void>((resolve) => {
    waveResultPopup(result, { onNext: actions.onNext ? () => (next = true) : null, onViewYards: () => (yards = true) }, resolve).mount(host);
  });
  // A Brukkarg yard opened and the player chose it: the Events card, on its Next yard box.
  if (yards) {
    requestWaveCard("yard");
    return;
  }
  const totem = result.wave?.totem;
  if (totem && result.wave?.beaten) {
    const wave = result.wave ? waveName(result.wave.wave, result.wave.firstBonusWave) : undefined;
    let place = false;
    await new Promise<void>((resolve) =>
      totemPopup(totem, resolve, wave, actions.onPlaceTotem ? () => (place = true) : null).mount(host),
    );
    // Placing it wins over the next wave: Build opens, the wave waits.
    if (place) {
      actions.onPlaceTotem?.(totem.type);
      return;
    }
  }
  // Wave 30 cleared the run: its prize to pick, unless the next wave starts now
  // (the Events button offers it again; `game/events/clearPicks.ts`).
  if (result.wave?.cleared && !next) requestClearPick();
  if (next) actions.onNext?.();
};

/**
 * The event's arrival on the yard, once per run on this device (the in-game
 * announcement hook): its banner in the player's look, its sentence, the
 * first prize, and "Start wave 1" or "Later".
 */
export const waveIntroPopup = (status: WaveStatus, onStart: () => void, onClose: () => void): Popup => {
  const popup = new Popup({ title: status.title, className: `wave-intro ${SHEET}`, onClose });
  const band = el("div", `wave-intro__banner${classicLook() ? " wave-intro__banner--classic" : ""}`);
  const picture = el("img", "wave-intro__banner-image");
  picture.alt = "";
  // The server names the banner by its path on the page (`/events/...`).
  picture.src = artUrl(classicLook() ? status.banner.classic : status.banner.modern);
  picture.addEventListener("error", () => band.remove(), { once: true });
  band.append(picture);
  const parts: HTMLElement[] = [band];
  if (status.text) parts.push(el("p", "wave-intro__text", status.text));
  const facts = el("ul", "wave-intro__facts");
  // Brukkarg War's waves pay no Glimmers and have no bonus waves: only the facts true of this event.
  const bonus = Math.max(0, status.waves - status.firstBonusWave + 1);
  const FACTS: (readonly [GameIconName, string])[] = [
    ["shield", "No loot lost"],
    ["tools", "Auto-repairs"],
    ...((status.prize?.glimmers ?? 0) > 0 ? [["eventcoin", "Glimmers per wave"] as const] : []),
    ...(bonus > 0 ? [["gift", `${bonus} bonus wave${bonus > 1 ? "s" : ""}`] as const] : []),
  ];
  for (const [icon, words] of FACTS) {
    const fact = el("li", "wave-intro__fact kit-pill");
    fact.append(gameIcon(icon, { size: 16, decorative: true, className: "wave-intro__fact-icon" }), el("span", "", words));
    facts.append(fact);
  }
  parts.push(facts);
  if (status.totemType !== null) parts.push(waveTrack(status.beaten, status.waves, status.totemType, status.firstBonusWave));
  const row = el("div", "wave-result__actions kit-foot");
  const later = laterButton("Later", "wave-result__later");
  later.addEventListener("click", () => popup.close());
  row.append(later);
  if (status.next !== null) {
    const start = el("button", "btn btn--primary wave-result__next");
    start.type = "button";
    start.append(gameIcon("swords", { size: 24, decorative: true, className: "wave-start-icon" }), ` ${startWaveWords(status.next, status.firstBonusWave)}`);
    start.addEventListener("click", () => {
      popup.close();
      onStart();
    });
    row.append(start);
  }
  parts.push(row);
  popup.setContent(...parts);
  return popup;
};
