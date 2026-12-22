import { effectLine, labAbilitiesOf, topRank } from "@/game/monsters/lab";
import {
  INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, hatchTime, maxTrainingLevel, monsterEntry,
  type LabAbility, type MonsterEntry,
} from "@/game/monsters/monsterCatalogue";
import { academiesOf } from "@/game/monsters/training";
import { BuildingCondition, type YardBuilding } from "@/game/yard/yardModel";
import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";
import { describe, lockerCard, researchDetailHead, researchRow, slotTitle } from "@/ui/monsters/researchParts";
import { monsterStats, statGrid } from "@/ui/monsters/monsterNumbers";
import { MonsterBuilding, MonstersTabId, revealPicked, type MonstersTab } from "@/ui/monsters/monstersTab";
import "@/ui/styles/locker.css";
import "@/ui/styles/train.css";
import "@/ui/styles/lab.css";
import type { EventJobContext } from "./EventJob";

interface ResearchRow {
  readonly monster: MonsterEntry;
  readonly ability?: LabAbility;
}

const LOCKER_ROSTER = [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS].map(monster => ({ monster }));
const LAB_ROSTER = (["surface", "inferno"] as const).flatMap(realm =>
  [...labAbilitiesOf(realm)].sort((a, b) => a.order - b.order).flatMap(ability => {
    const monster = monsterEntry(ability.id);
    return monster ? [{ monster, ability }] : [];
  }),
);

/**
 * Dominion grants the combined Surface and Inferno roster at its top level
 * and each ability at its top rank. These tabs display that fixed event rule
 * using the native job layouts without binding to permanent yard data.
 */
export function researchJob(context: EventJobContext): MonstersTab {
  const locker = context.building.type === MonsterBuilding.LOCKER;
  const lab = context.building.type === MonsterBuilding.LAB;
  const roster: readonly ResearchRow[] = lab ? LAB_ROSTER : LOCKER_ROSTER;
  const root = el("div", locker ? "locker" : lab ? "train lab" : "train");
  const slots = el("div", lab ? "train__slots lab__slot" : "train__slots");
  const split = el("div", locker ? "locker__body" : "locker__split train__split");
  const list = el("ul", locker ? "locker__grid" : "locker__list");
  list.setAttribute("aria-label", lab ? "Monster abilities" : "Monsters");
  const detail = el("section", locker ? "locker__detail kit-plate" : "locker__detail");
  detail.setAttribute("aria-live", "polite");
  split.append(list, detail);
  if (!locker) root.append(slots);
  root.append(split);

  let selected = roster[0]!;
  let detailsOpen = false;
  let hatch: HTMLButtonElement | undefined;

  const drawHatchAvailability = (): void => {
    if (!hatch) return;
    const state = context.state();
    const reason = state.preparing ? "Hatching opens when the event starts."
      : state.now >= state.endsAt ? "The event has ended." : null;
    hatch.disabled = reason !== null || context.pending();
    hatch.title = reason ?? `Hatch ${selected.monster.name}`;
  };

  const drawDetail = (): void => {
    hatch = undefined;
    const { monster, ability } = selected;
    const { head, heading } = researchDetailHead(monster);
    const action = el("div", "locker-detail__action");
    const blurb = el("p", "locker-detail__blurb");

    if (ability) {
      const rank = topRank(ability);
      heading.append(
        el("p", "locker-detail__facts", `${ability.name} · rank ${rank} of ${rank}`),
        el("p", "locker-detail__stats", effectLine(ability, rank)),
      );
      action.append(el("p", "locker-detail__note", `${ability.name} is fully researched.`));
      blurb.textContent = ability.upgradeDescription;
      detail.replaceChildren(head, action, blurb);
      return;
    }

    const level = maxTrainingLevel(monster.id);
    const stats = statGrid(monsterStats(monster.id, level).flatMap(stat => {
      if (locker && (stat.label === "Hatch cost" || stat.label === "Hatch time")) return [];
      if (stat.label !== "Hatch time") return [stat];
      const seconds = hatchTime(monster.id, level);
      // The event's base hatchery rate is ten times the normal rate.
      return [seconds === undefined ? stat : { ...stat, value: formatCountdown(Math.max(1, Math.ceil(seconds / 10))) }];
    }));
    stats.classList.add("locker-detail__stats");
    blurb.append(...describe(monster.description));

    if (locker) {
      const more = el("button", "btn btn--ghost hatch-info__details locker-detail__more", "Details");
      more.type = "button";
      const syncDetails = () => {
        more.setAttribute("aria-expanded", String(detailsOpen));
        blurb.hidden = !detailsOpen;
      };
      more.addEventListener("click", () => {
        detailsOpen = !detailsOpen;
        syncDetails();
      });
      syncDetails();
      const facts = el("div", "locker-detail__row");
      facts.append(stats, more);
      hatch = el("button", "btn locker-detail__hatch", "Hatch");
      hatch.type = "button";
      hatch.addEventListener("click", () => context.open(MonstersTabId.HATCH, { monster: monster.id }));
      drawHatchAvailability();
      action.append(hatch);
      detail.replaceChildren(head, facts, blurb, action);
    } else {
      heading.append(el("p", "locker-detail__facts", `Level ${level} of ${level}`), stats);
      action.append(el("p", "locker-detail__note", `${monster.name} is fully trained.`));
      detail.replaceChildren(head, action, blurb);
    }
  };

  const buttons = new Map<string, HTMLButtonElement>();
  const select = (row: ResearchRow) => {
    buttons.get(selected.monster.id)?.setAttribute("aria-pressed", "false");
    selected = row;
    buttons.get(selected.monster.id)?.setAttribute("aria-pressed", "true");
    drawDetail();
  };
  for (const row of roster) {
    const { monster, ability } = row;
    const selection = { monster, selected: row === selected, select: () => select(row) };
    let button: HTMLButtonElement;
    if (locker) {
      const state = el("span", "hatch-monster__note locker-card__state");
      state.append(el("span", "u-visually-hidden", "Unlocked"));
      button = lockerCard({ ...selection, kind: "unlocked", state });
      button.title = `${monster.name} is unlocked`;
    } else {
      const level = ability ? topRank(ability) : maxTrainingLevel(monster.id);
      button = researchRow({
        ...selection, kind: "max", progress: `${ability ? "Rank" : "Level"} ${level}/${level}`,
        state: el("span", "locker-row__state", ability ? "Fully researched" : "Fully trained"),
        ...(ability && { effect: effectLine(ability, level) }),
      });
    }
    buttons.set(monster.id, button);
    const item = el("li", "");
    item.append(button);
    list.append(item);
  }

  const update = (): void => {
    drawHatchAvailability();
    if (locker) return;
    const yard = context.yard();
    const buildings = lab ? yard.buildings.filter(building => building.id === context.building.id) : academiesOf(yard);
    slots.replaceChildren(...buildings.map((building, index) => jobSlot(building, lab ? "Monster Lab" : `Academy ${index + 1}`)));
  };

  return {
    element: root,
    show(focus) {
      const wanted = roster.find(row => row.monster.id === focus.monster);
      select(wanted ?? selected);
      update();
      revealPicked(list);
    },
    update,
    tick: drawHatchAvailability,
    destroy: () => root.remove(),
  };
}

function jobSlot(building: YardBuilding, title: string): HTMLElement {
  const damaged = building.condition !== BuildingCondition.HEALTHY;
  const card = el("section", `train-slot train-slot--${damaged ? "damaged" : "idle"}`);
  card.setAttribute("aria-label", title);
  const head = el("div", "train-slot__head");
  head.append(slotTitle(title, building.level), " ", el("span", "train-slot__state", damaged ? "Needs repair" : "Idle"));
  card.append(head);
  return card;
}
