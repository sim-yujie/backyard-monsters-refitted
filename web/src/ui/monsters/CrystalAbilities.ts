import type { ChampionActions } from "@/api/yardChampion";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import {
  ABILITIES_PER_CHAMPION,
  CHAMPION_ABILITIES,
  CRYSTAL_CHAMPION_NAMES,
  CRYSTAL_CHAMPION_TYPES,
  CRYSTAL_ICON,
  abilitiesUnlocked,
  championIdOf,
  crystalShade,
  crystalsHeld,
  ownedEntry,
  type AbilityInfo,
} from "@/game/events/crystals";
import { championPortrait, showPortrait } from "@/game/portraits";
import { crystalArt, crystalImage, crystalShadeImage, crystalStill } from "@/ui/events/crystalArt";
import { eventsArt } from "@/ui/events/eventsArt";
import { infoKey } from "@/ui/infoKey";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/crystals.css";
import { artUrl } from "@/artUrl";

/**
 * The Champion tab's Abilities view and its pop-ups (Monster Madness
 * crystals, owner's grilling 27 Nov 2026; neon's design A and pop-up 1):
 *
 * - {@link CrystalAbilities}: the crystals held, then Gorgo, Drull, Fomor,
 *   Korath and Krampus (the player's own, type 7), a row each: portrait, name and level (or "Not owned"), his three
 *   abilities in unlock order (unlocked, next, locked) and Unlock for one
 *   crystal; one line under them names the ability last touched.
 * - {@link confirmUnlock}: Unlock asks first, a crystal being a week's work.
 * - {@link showAbilityUnlocked}: the champion's portrait and the new ability.
 * - {@link showCrystalEarned}: a clear's crystal, with Spend now.
 *
 * The words and counts are `game/events/crystals.ts`; the server checks every
 * spend (`champion/crystal`).
 */

/**
 * Each ability's icon: its painting (the Obsidian Hide style, owner's pick C1, 28 Nov 2026) seen through a
 * cushion-cut gem's facets (owner's pick C of three gem framings, 28 Nov 2026), baked at 192 px by
 * `shots/art5/bake.py`. A locked slot shows the same gem as dull dark stone (`<name>.locked.webp`).
 * The fight's status stickers (`/status-icons/`) stay as they are; the abilities do not borrow them.
 */
const ABILITY_ICON: Readonly<Record<AbilityInfo["id"], string>> = {
  stoneSkin: "stone-skin",
  chestPound: "chest-pound",
  groundSlam: "ground-slam",
  bloodthirst: "bloodthirst",
  twinBite: "twin-bite",
  obsidianHide: "obsidian-hide",
  healingMist: "healing-mist",
  bubble: "bubble",
  acidSpit: "acid-spit",
  burn: "burn",
  breathOfFire: "breath-of-fire",
  fistsOfDoom: "fists-of-doom",
  // Krampus's own ice gems (patch 12.4; owner's picks of 20 Dec 2026).
  frostbite: "frostbite",
  iceShards: "ice-shards",
  blizzardStomp: "blizzard-stomp",
};

/** The ability's gem; its dull stone when `locked`. */
export const abilityIconUrl = (ability: AbilityInfo, locked = false): string =>
  artUrl(`/ui/abilities/gem-c/${ABILITY_ICON[ability.id]}${locked ? ".locked" : ""}.webp`);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const image = (src: string, className: string, alt = ""): HTMLImageElement => {
  const picture = el("img", className);
  picture.src = src;
  picture.alt = alt;
  picture.decoding = "async";
  return picture;
};

/** The ability's gem as an image (its dull stone when `locked`). */
const abilityIcon = (ability: AbilityInfo, className: string, locked = false): HTMLImageElement =>
  image(abilityIconUrl(ability, locked), className);

/** The crystal's still picture, for the small icons in buttons and tabs (`crystalArt` for the bigger, moving one). */
export const crystalIcon = (className = "crystal-icon"): HTMLImageElement => crystalImage(CRYSTAL_ICON, className);

/** The player's champion of type `t` as the row shows it: level, and whether frozen; null when not owned. */
type CrystalChampion = Pick<ChampionSaveEntry, "t" | "status" | "l">;
type CrystalSave = Pick<BaseLoadResponse, "rewards"> & { readonly champion?: readonly CrystalChampion[] | null };

export const ownedChampion = (
  champions: readonly CrystalChampion[] | null | undefined,
  t: number,
): { level: number; frozen: boolean } | null => {
  // In the cage or frozen; a juiced one is not owned (`ownedEntry`, the server's rule too).
  const entry = ownedEntry(champions, t);
  if (!entry) return null;
  return { level: Math.max(1, Math.floor(Number(entry.l) || 1)), frozen: Number(entry.status ?? 0) === 1 };
};

/** Korath, whose Breath of Fire and Fists of Doom a fight gates by his level. */
const KORATH_TYPE = 4;

/** Whether the champion is below the level an ability needs (`ABILITY_LEVELS`). */
const waitsForLevel = (ability: AbilityInfo, owned: { level: number } | null): boolean =>
  ability.fromLevel > 1 && (owned?.level ?? 1) < ability.fromLevel;

/**
 * What the line under the rows (and the Unlock pop-ups) adds under the
 * sentence, or null. `unlocked`: the ability is his already. One not
 * unlocked yet waits for his level (owner, 29 Nov 2026); one unlocked works
 * at any level, but Korath's Breath of Fire and Fists of Doom, which a fight
 * gates by his level as Flash did.
 */
export const unlockNote = (
  t: number,
  ability: AbilityInfo,
  owned: { level: number } | null,
  unlocked = false,
): string | null => {
  const name = CRYSTAL_CHAMPION_NAMES[t] ?? "him";
  if (!owned) return `Needs ${name}.`;
  if (!waitsForLevel(ability, owned)) return null;
  if (!unlocked) return `Needs ${name} at level ${ability.fromLevel}.`;
  const index = (CHAMPION_ABILITIES[t] ?? []).findIndex((one) => one.id === ability.id);
  return t === KORATH_TYPE && index > 0 ? `Works from ${name} level ${ability.fromLevel}.` : null;
};


/** The Abilities head's "?" line. */
export const CRYSTALS_HOW = "1 crystal unlocks 1 ability. Win crystals by clearing events.";

export interface CrystalAbilitiesOptions {
  readonly read: () => CrystalSave;
  readonly actions?: Pick<ChampionActions, "crystal">;
  /** Event champions already have their abilities and do not use account crystals. */
  readonly readOnly?: boolean;
  /** Where its pop-ups mount; the page body by default. */
  readonly popups?: () => HTMLElement;
}

/** The Abilities view: crystals held, and every crystal champion's three abilities. */
export class CrystalAbilities {
  readonly element: HTMLElement;
  private readonly options: CrystalAbilitiesOptions;
  private readonly count: HTMLElement;
  private readonly total: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly inspector: HTMLElement;
  private readonly status: HTMLElement;
  private busy = false;
  private picked: { t: number; index: number } | null = null;
  /** The ability being unlocked: its slot stays grey while its pop-up is up (neon r1). */
  private holding: { t: number; index: number } | null = null;
  /** The ability just unlocked, whose slot turns from grey to colour on the next render. */
  private fresh: { t: number; index: number } | null = null;

  constructor(options: CrystalAbilitiesOptions) {
    this.options = options;
    this.element = el("div", "crystal-abilities");
    const head = el("div", "crystal-abilities__head");
    const held = el("div", "crystal-abilities__held");
    this.count = el("strong", "crystal-abilities__count");
    held.append(crystalArt("crystal-abilities__crystal"), this.count);
    held.setAttribute("aria-live", "polite");
    this.total = el("span", "crystal-abilities__total");
    // The how-to line waits behind a "?" beside the count (window trim, 18 Dec 2026); kept for a screen reader.
    const how = el("p", "crystal-abilities__how u-visually-hidden", CRYSTALS_HOW);
    const key = infoKey(() => CRYSTALS_HOW, "crystals");
    key.classList.add("crystal-abilities__key");
    if (!options.readOnly) head.append(held, key, how);
    head.append(this.total);
    this.rows = el("ol", "crystal-abilities__rows panel__list");
    this.inspector = el("p", "crystal-abilities__inspector");
    this.status = el("p", "crystal-abilities__status");
    this.status.setAttribute("role", "status");
    this.element.append(head, this.rows, this.inspector, this.status);
  }

  render(): void {
    const save = this.options.read();
    const crystals = crystalsHeld(save.rewards);
    this.count.textContent = String(crystals);
    this.count.setAttribute("aria-label", `${crystals} ${crystals === 1 ? "crystal" : "crystals"}`);
    const unlocked = CRYSTAL_CHAMPION_TYPES.reduce((sum, t) => sum + abilitiesUnlocked(save.rewards, t), 0);
    this.total.textContent = `${unlocked} / ${CRYSTAL_CHAMPION_TYPES.length * ABILITIES_PER_CHAMPION} unlocked`;
    this.total.title = "Abilities unlocked";
    this.rows.replaceChildren(...CRYSTAL_CHAMPION_TYPES.map((t) => this.row(t, save, crystals)));
    this.fresh = null;
    this.showPicked(save);
  }

  private row(t: number, save: CrystalSave, crystals: number): HTMLElement {
    const owned = ownedChampion(save.champion, t);
    const count = abilitiesUnlocked(save.rewards, t);
    const abilities = CHAMPION_ABILITIES[t] ?? [];
    const row = el("li", `crystal-row${owned ? "" : " crystal-row--unowned"}`);
    row.dataset.type = String(t);
    // His crystal colour lights the abilities he has unlocked (owner, 30 Nov 2026).
    const shade = crystalShade(t);
    if (shade) row.style.setProperty("--crystal-shade", shade.rgb);

    const who = el("div", "crystal-row__who");
    const portrait = el("img", "crystal-row__portrait");
    portrait.alt = "";
    showPortrait(portrait, championPortrait(championIdOf(t), owned?.level ?? 1, "icon"));
    const name = el("div", "crystal-row__name");
    name.append(el("strong", "", CRYSTAL_CHAMPION_NAMES[t] ?? ""));
    const pill = owned
      ? el("span", "crystal-pill", owned.frozen ? `Lv ${owned.level} · Frozen` : `Lv ${owned.level}`)
      : el("span", "crystal-pill crystal-pill--muted", "Not owned");
    name.append(pill);
    who.append(portrait, name);

    const slots = el("div", "crystal-row__slots");
    abilities.forEach((ability, index) => {
      // A champion not owned has no "next": his slot after the unlocked ones
      // says "Not owned" in place of the pink Next badge (owner, 29 Nov 2026).
      const state = index < count ? "unlocked" : index === count && owned ? "next" : "locked";
      const slot = el("button", `crystal-slot crystal-slot--${state}`);
      slot.type = "button";
      // Grey until unlocked, then in colour (owner, 30 Nov 2026): the next one too is still grey, and
      // the one being unlocked until its pop-up closes, when it turns ({@link spend}).
      const holding = state === "unlocked" && this.holding?.t === t && this.holding.index === index;
      slot.append(abilityIcon(ability, "crystal-slot__icon", state !== "unlocked" || holding), el("span", "crystal-slot__name", ability.name));
      if (holding) slot.classList.add("crystal-slot--holding");
      // The turn is an animation: none on Low Quality or with less motion (it simply shows in colour).
      if (state === "unlocked" && this.fresh?.t === t && this.fresh.index === index && !crystalStill()) {
        slot.classList.add("crystal-slot--fresh");
      }
      if (state === "next" && crystals > 0 && owned && !waitsForLevel(ability, owned)) {
        slot.classList.add("crystal-slot--ready");
      }
      if (ability.fromLevel > 1) {
        const gate = el("span", "crystal-slot__gate", `Lv ${ability.fromLevel}+`);
        if (owned && !waitsForLevel(ability, owned)) gate.classList.add("crystal-slot__gate--met");
        slot.append(gate);
      }
      if (state === "locked") slot.append(eventsArt("lock", 12, "crystal-slot__lock"));
      if (state === "next") slot.append(el("span", "crystal-slot__next", "Next"));
      const unowned = !owned && index === count;
      if (unowned) {
        slot.classList.add("crystal-slot--unowned");
        slot.append(el("span", "crystal-slot__next crystal-slot__next--unowned", "Not owned"));
      }
      const words = unowned ? "not owned" : { unlocked: "unlocked", next: "next to unlock", locked: "locked" }[state];
      slot.setAttribute("aria-label", `${ability.name}, ${words}. ${ability.line}`);
      const shown = this.picked ?? this.firstNext(save);
      slot.setAttribute("aria-pressed", String(shown?.t === t && shown.index === index));
      slot.addEventListener("click", () => {
        this.picked = { t, index };
        this.render();
      });
      slots.append(slot);
    });

    const act = el("div", "crystal-row__act");
    if (count >= ABILITIES_PER_CHAMPION) {
      act.append(el("span", "crystal-row__done", "3/3 ✓"));
    } else if (!this.options.readOnly) {
      const unlock = el("button", "btn btn--primary crystal-row__unlock");
      unlock.type = "button";
      unlock.append(el("span", "", "Unlock"), crystalIcon("crystal-row__unlock-icon"), el("span", "crystal-row__cost", "1"));
      // Only a champion the player owns takes a crystal, and only at the
      // level its next ability needs (owner, 29 Nov 2026).
      const next = abilities[count];
      const low = next !== undefined && waitsForLevel(next, owned);
      unlock.disabled = crystals < 1 || this.busy || !this.options.actions || !owned || low;
      unlock.title = !owned
        ? "Not owned"
        : low
          ? `Needs level ${next.fromLevel}`
          : crystals < 1
            ? "No crystal yet"
            : `Unlock ${next?.name ?? ""}`;
      unlock.setAttribute("aria-label", `Unlock ${abilities[count]?.name ?? ""} for ${CRYSTAL_CHAMPION_NAMES[t]}, 1 crystal`);
      unlock.addEventListener("click", () => void this.spend(t, count, owned));
      act.append(unlock);
    }
    row.append(who, slots, act);
    return row;
  }

  private showPicked(save: CrystalSave): void {
    const picked = this.picked ?? this.firstNext(save);
    const ability = picked ? CHAMPION_ABILITIES[picked.t]?.[picked.index] : undefined;
    if (!picked || !ability) {
      this.inspector.replaceChildren();
      return;
    }
    const note = unlockNote(
      picked.t,
      ability,
      ownedChampion(save.champion, picked.t),
      picked.index < abilitiesUnlocked(save.rewards, picked.t),
    );
    // Grey until it is unlocked, like its slot (and while its unlock pop-up is still up).
    const lit =
      picked.index < abilitiesUnlocked(save.rewards, picked.t) &&
      !(this.holding?.t === picked.t && this.holding.index === picked.index);
    this.inspector.replaceChildren(
      abilityIcon(ability, "crystal-abilities__inspector-icon", !lit),
      el("strong", "", `${ability.name}: `),
      document.createTextNode(ability.line),
      ...(note ? [el("span", "crystal-abilities__note", ` ${note}`)] : []),
    );
  }

  private firstNext(save: Pick<BaseLoadResponse, "rewards">): { t: number; index: number } | null {
    for (const t of CRYSTAL_CHAMPION_TYPES) {
      const count = abilitiesUnlocked(save.rewards, t);
      if (count < ABILITIES_PER_CHAMPION) return { t, index: count };
    }
    return null;
  }

  private async spend(t: number, index: number, owned: { level: number } | null): Promise<void> {
    const actions = this.options.actions;
    const ability = CHAMPION_ABILITIES[t]?.[index];
    if (this.options.readOnly || !actions || !ability || this.busy) return;
    // Busy from the first click, through the confirm: a second click (or a
    // second row's Unlock) cannot stack another confirm and spend twice (B10-29).
    this.busy = true;
    this.render();
    const container = this.options.popups?.() ?? document.body;
    const held = crystalsHeld(this.options.read().rewards);
    if (!(await confirmUnlock(container, t, ability, owned, held))) {
      this.busy = false;
      this.render();
      return;
    }
    this.status.textContent = "";
    const result = await actions.crystal(t);
    this.busy = false;
    if (result.ok) {
      // The ability the server unlocked, from its count, not the row as it was clicked.
      const unlocked = Math.max(0, result.report.abilities - 1);
      this.picked = { t, index: unlocked };
      // Grey behind the pop-up; when it closes, the slot itself turns from grey to his colour.
      this.holding = { t, index: unlocked };
      showAbilityUnlocked(container, t, unlocked, owned, () => {
        this.holding = null;
        this.fresh = { t, index: unlocked };
        this.render();
      });
    } else {
      this.status.textContent = result.refusal.message;
    }
    this.render();
  }
}

/** The portrait with `icon` (the ability's gem) on its corner, as both pop-ups show it. */
const hero = (t: number, level: number, icon: HTMLElement): HTMLElement => {
  const wrap = el("div", "crystal-hero");
  const portrait = el("img", "crystal-hero__portrait");
  portrait.alt = CRYSTAL_CHAMPION_NAMES[t] ?? "";
  showPortrait(portrait, championPortrait(championIdOf(t), level, "card"));
  wrap.append(portrait, icon);
  return wrap;
};

/**
 * The ability's gem as the crystal goes into it (owner's pick, 30 Nov 2026):
 * the crystal comes down onto the grey gem, its mist turns the champion's
 * colour, it sinks in, and the gem lights up in colour with his glow. Standing
 * still (Low Quality, less motion): the lit gem and its glow at once.
 */
const embedIcon = (t: number, ability: AbilityInfo): HTMLElement => {
  const still = crystalStill();
  const embed = el("span", `crystal-hero__icon crystal-embed${still ? " crystal-embed--still" : ""}`);
  const shade = crystalShade(t);
  if (shade) embed.style.setProperty("--crystal-shade", shade.rgb);
  embed.append(abilityIcon(ability, "crystal-embed__grey", true), el("span", "crystal-embed__glow"), abilityIcon(ability, "crystal-embed__lit"));
  if (!still) {
    const fly = el("span", "crystal-embed__fly");
    fly.setAttribute("aria-hidden", "true");
    fly.append(crystalArt("crystal-embed__crystal", { still: false }));
    const shaded = crystalShadeImage(t, "crystal-embed__shade");
    if (shaded) fly.append(shaded);
    embed.append(fly);
  }
  return embed;
};

const actionsRow = (...buttons: HTMLElement[]): HTMLElement => {
  const row = el("div", "crystal-dialog__actions");
  row.append(...buttons);
  return row;
};

const button = (text: string, className: string, onClick: () => void): HTMLButtonElement => {
  const element = el("button", `btn ${className}`);
  element.type = "button";
  element.addEventListener("click", onClick);
  element.append(el("span", "", text));
  if (className.includes("crystal-dialog__go")) element.append(crystalIcon("crystal-dialog__button-icon"), el("span", "", "1"));
  return element;
};

/** Unlock asks first; true on Unlock, false on Cancel, Escape or the scrim. */
export const confirmUnlock = (
  container: HTMLElement,
  t: number,
  ability: AbilityInfo,
  owned: { level: number } | null,
  held?: number,
): Promise<boolean> =>
  new Promise((resolve) => {
    let answered = false;
    const answer = (value: boolean): void => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const popup = new Popup({ title: "Unlock ability?", className: "crystal-dialog kit win-popup", onClose: () => answer(false) });
    const note = unlockNote(t, ability, owned);
    const index = (CHAMPION_ABILITIES[t] ?? []).indexOf(ability);
    popup.setContent(
      // Not unlocked yet: the gem is still grey.
      hero(t, owned?.level ?? 1, abilityIcon(ability, "crystal-hero__icon", true)),
      el("h3", "crystal-dialog__name", `${CRYSTAL_CHAMPION_NAMES[t]} · ${ability.name}`),
      el("p", "crystal-dialog__sub", `Ability ${index + 1}`),
      el("p", "crystal-dialog__line", ability.line),
      ...(note ? [el("p", "crystal-dialog__note", note)] : []),
      ...(held !== undefined ? [el("p", "crystal-dialog__sub crystal-dialog__balance", `Crystals: ${held} → ${held - 1}`)] : []),
      actionsRow(
        button("Cancel", "crystal-dialog__cancel", () => popup.close()),
        button("Unlock", "btn--primary crystal-dialog__go", () => {
          answer(true);
          popup.close();
        }),
      ),
    );
    popup.mount(container);
  });

/**
 * The proper unlock pop-up (owner): the champion's portrait and the new
 * ability, the crystal going into its gem ({@link embedIcon}). `onClose` runs
 * once it closes.
 */
export const showAbilityUnlocked = (
  container: HTMLElement,
  t: number,
  index: number,
  owned: { level: number } | null,
  onClose?: () => void,
): Popup | null => {
  const ability = CHAMPION_ABILITIES[t]?.[index];
  if (!ability) return null;
  const popup = new Popup({
    title: "Ability unlocked",
    className: "crystal-dialog crystal-dialog--unlocked kit win-popup",
    ...(onClose ? { onClose } : {}),
  });
  const note = unlockNote(t, ability, owned, true);
  popup.setContent(
    hero(t, owned?.level ?? 1, embedIcon(t, ability)),
    el("h3", "crystal-dialog__name", ability.name),
    el("p", "crystal-dialog__sub", `${CRYSTAL_CHAMPION_NAMES[t]} · Ability ${index + 1}`),
    el("p", "crystal-dialog__line", ability.line),
    ...(note ? [el("p", "crystal-dialog__note", note)] : []),
    actionsRow(button("OK", "btn--primary", () => popup.close())),
  );
  popup.mount(container);
  return popup;
};

/**
 * A clear's crystal: +1, and Spend now opens the Abilities view. Also on a
 * load that paid clears whose claims closed unclaimed (`count` of them).
 * When no owned champion can take a crystal (`canSpend` false,
 * `canTakeCrystal`) it shows OK only (owner, 29 Nov 2026).
 */
export const showCrystalEarned = (
  container: HTMLElement,
  held: number,
  onSpend: () => void,
  count = 1,
  canSpend = true,
): Popup => {
  const popup = new Popup({ title: "Crystal earned", className: "crystal-dialog crystal-dialog--earned kit win-popup" });
  const big = el("div", "crystal-dialog__earned");
  big.append(crystalArt("crystal-dialog__earned-icon"), el("strong", "", count === 1 ? "+1 Crystal" : `+${count} Crystals`));
  popup.setContent(
    big,
    el("p", "crystal-dialog__line", "Unlock your champion's next ability."),
    el("p", "crystal-dialog__sub", `You hold ${held}.`),
    canSpend
      ? actionsRow(
          button("Later", "crystal-dialog__cancel", () => popup.close()),
          button("Spend now", "btn--primary", () => {
            popup.close();
            onSpend();
          }),
        )
      : actionsRow(button("OK", "btn--primary crystal-dialog__ok", () => popup.close())),
  );
  popup.mount(container);
  return popup;
};
