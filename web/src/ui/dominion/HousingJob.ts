import type { PracticeView, PracticeYard } from "@/api/dominionTypes";
import {
  BUNKER_PUTTY_RATE, BUNKER_TYPE, bunkerPutty, bunkerState, fillRows, spaceEach,
} from "@/game/monsters/bunker";
import { housingBuildings } from "@/game/monsters/housing";
import { livingHere } from "@/game/monsters/housingPanel";
import { juiceGoo, juicerStatus } from "@/game/monsters/juice";
import { compareListOrder, hatchCost, isInfernoMonster, maxTrainingLevel, monsterEntry } from "@/game/monsters/monsterCatalogue";
import { el } from "@/ui/dom";
import { formatAmount } from "@/ui/format";
import { HousingJuice } from "@/ui/monsters/HousingJuice";
import { HousingView } from "@/ui/monsters/HousingView";
import { housingSection, statusLine } from "@/ui/monsters/housingParts";
import { MonstersTabId, type MonstersTab } from "@/ui/monsters/monstersTab";
import { YardChangeReason } from "@/game/yard/YardStore";
import { QuantityStepper } from "@/ui/QuantityStepper";
import { resourceAmount } from "@/ui/resourceIcon";
import { scrollFade } from "@/ui/scrollFade";
import { bunkerMonsterName, takingOutText } from "@/ui/yard/BunkerPanel";
import { armyIn, eventYardLoad } from "./eventYardLoad";
import { eventOrder, type EventJobContext } from "./EventJob";

const eventAcademy = (ids: string[]) => Object.fromEntries(
  ids.map(id => [id, { level: maxTrainingLevel(id) }]),
);

/** Each yard's windows work on the monsters housed in that yard. */
const monsterLoad = (view: PracticeView, tile: PracticeYard, garrison: string[] = []) => {
  const { housed } = armyIn(view, tile);
  return {
    ...eventYardLoad(view, tile),
    monsters: { housed },
    academy: eventAcademy([...Object.keys(housed), ...garrison]),
    infernoacademy: eventAcademy(Object.keys(housed).filter(isInfernoMonster)),
  };
};

const eventBlocked = (view: PracticeView, beforeStart: string): string | null => {
  if (view.now >= view.endsAt) return "The event has ended.";
  return view.preparing ? beforeStart : null;
};

export function housingJob(ctx: EventJobContext): MonstersTab {
  const element = el("div", "housing");
  const scroll = el("div", "housing__scroll");
  const view = new HousingView({
    housing: () => {
      const state = ctx.state();
      const save = state.yard?.mine ? monsterLoad(state, state.yard) : null;
      const { used, capacity } = state.yard ? armyIn(state, state.yard) : state.army;
      return {
        buildings: save ? housingBuildings(save, state.now) : [],
        army: save ? livingHere(save) : [],
        summary: { used, total: capacity },
      };
    },
    selectBuilding: buildingId => ctx.open(MonstersTabId.HOUSING, { buildingId }),
    openMonster: monster => ctx.open(MonstersTabId.HATCH, { monster }),
    onHatch: () => ctx.open(MonstersTabId.HATCH),
    hatchBlocked: () => eventBlocked(ctx.state(), "Hatching opens when the event begins."),
  });
  scroll.append(view.element);
  element.append(scroll);
  if (ctx.moveMonsters) scroll.append(press("btn btn--outline housing-living__move", "Move monsters", ctx.moveMonsters));
  const stopFade = scrollFade(scroll, view.element);
  return {
    element,
    show: focus => {
      view.setFocus(focus.buildingId ?? ctx.building.id);
      view.render();
    },
    update: () => view.render(),
    tick: () => undefined,
    destroy: () => { stopFade(); view.destroy(); element.remove(); },
  };
}

export function juiceJob(ctx: EventJobContext): MonstersTab {
  const element = el("div", "housing housing--juice");
  const scroll = el("div", "housing__scroll");
  const status = statusLine();
  const section = housingSection("housing-juicer", "Monster Juicer");
  const blocked = () => eventBlocked(ctx.state(), "Bunker stocking and juicing open when the event begins.");
  const view = new HousingJuice({
    store: {
      get save() {
        const state = ctx.state();
        const save = monsterLoad(state, state.yard!);
        // Dominion has no Magma to pay for the Inferno monsters an older world may still house.
        const housed = Object.fromEntries(Object.entries(save.monsters.housed).filter(([id]) => !isInfernoMonster(id)));
        return { ...save, monsters: { housed } };
      },
      get kind() { return ctx.yard().kind; },
      get resources() { return ctx.state().resources; },
      get caps() {
        const { cap } = ctx.state();
        return { r1: cap, r2: cap, r3: cap, r4: cap };
      },
      isRunning: ctx.pending,
    },
    blocked,
    onStatus: next => status.set(next),
    actions: {
      juice: monsters => eventOrder(ctx, blocked(),
        { kind: "juice", cell: ctx.state().yard!.id, monsters: { ...monsters } }, view => view.juiceResult),
    },
  });
  section.append(view.element);
  scroll.append(section);
  element.append(status.element, scroll);
  const stopFade = scrollFade(scroll, section);
  return {
    element, show: () => view.render(), tick: () => view.syncPending(),
    update: change => {
      if (change.reason !== YardChangeReason.PENDING) view.render();
      view.syncPending();
    },
    destroy: () => { stopFade(); view.destroy(); element.remove(); },
  };
}

const press = (className: string, label: string, run: () => void): HTMLButtonElement => {
  const button = el("button", className, label);
  button.type = "button";
  button.onclick = run;
  return button;
};

type StockRow = {
  readonly id: string;
  readonly name: string;
  readonly held: number;
  readonly max: () => number;
  readonly sub: string;
  readonly taking: boolean;
  readonly putty?: (count: number) => number;
  readonly goo?: (count: number) => number;
};

export function bunkerJob(ctx: EventJobContext): MonstersTab {
  const element = el("div", "housing housing--bunker");
  const scroll = el("div", "housing__scroll");
  const section = housingSection("housing-bunkers", "Monster Bunker");
  const pick = el("div", "bunker-switch housing-bunkers__pick");
  pick.setAttribute("role", "group");
  pick.setAttribute("aria-label", "Bunkers");
  const panel = el("section", "bunker");
  panel.setAttribute("aria-label", "Monster Bunker");
  section.append(pick, panel);
  scroll.append(section);
  element.append(scroll);
  const stopFade = scrollFade(scroll, section);
  const steppers: QuantityStepper[] = [];
  const syncRows: (() => void)[] = [];
  let issuing = false;
  let destroyed = false;
  let key = "";
  let cancelConfirmation: (() => void) | null = null;

  const blocked = (): string | null => {
    const state = ctx.state();
    const building = ctx.yard().buildings.find(other => other.id === ctx.building.id);
    if (!state.yard?.mine || !building) return "Choose one of your Monster Bunkers.";
    if (building.hp === 0) return "Repair this bunker before loading monsters.";
    return eventBlocked(state, "Bunker stocking opens when the event begins.");
  };

  function sync(): void {
    for (const syncRow of syncRows) syncRow();
  }

  async function order(row: StockRow, count: number): Promise<void> {
    const cell = ctx.state().yard?.id;
    if (issuing || ctx.pending() || blocked() || cell === undefined || count < 1 || count > row.max()) return;
    issuing = true;
    sync();
    try {
      await ctx.command({
        kind: "garrison", cell, id: ctx.building.id, monster: row.id,
        count: row.held + (row.taking ? -count : count),
      });
    } catch {
      // The event command handler displays the refusal.
    } finally {
      issuing = false;
      if (!destroyed) render();
    }
  }

  function renderRow(row: StockRow): HTMLElement {
    const item = el("li", "bunker__row");
    item.dataset.monster = row.id;
    item.append(bunkerMonsterName(row.id, row.sub));
    const controls = el("div", "bunker__out-controls");
    const removeLabel = row.goo ? "Juice" : "Remove";
    const label = row.taking ? removeLabel : "Move to bunker";
    const action = press(row.taking ? "btn bunker__take" : "btn btn--primary bunker__move", label, () => {
      if (!row.taking) {
        void order(row, count);
        return;
      }
      cancelConfirmation?.();
      const confirm = el("div", "bunker__confirm");
      confirm.setAttribute("role", "group");
      confirm.setAttribute("aria-label", `Confirm ${removeLabel.toLowerCase()}`);
      const what = `${formatAmount(count)} ${row.name}`;
      const message = el("p", "bunker__question");
      if (row.goo) message.append(`Juice ${what} for `, resourceAmount("r4", formatAmount(row.goo(count))), "? They are gone for good.");
      else message.textContent = `Remove ${what}? They are deleted and nothing is refunded.`;
      const buttons = el("div", "map-row");
      const close = () => {
        confirm.remove();
        cancelConfirmation = null;
        sync();
      };
      const yes = press("btn btn--danger bunker__yes", `Yes, ${removeLabel.toLowerCase()}`, () => {
        close();
        void order(row, count);
      });
      const cancel = () => { close(); action.focus(); };
      buttons.append(yes, press("btn", "Keep them", cancel));
      confirm.append(message, buttons);
      confirm.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        cancel();
      });
      cancelConfirmation = close;
      item.append(confirm);
      sync();
      yes.focus();
    });
    let count = 0;
    const set = (value: number) => {
      count = Math.max(0, Math.min(row.max(), value));
      rewrite();
    };
    const stepper = new QuantityStepper({
      block: "bunker",
      inputLabel: `${row.name} to ${row.taking ? "take out" : "put in"}`,
      fewerLabel: `Fewer ${row.name}`,
      moreLabel: `More ${row.name}`,
      fillTitle: row.taking ? "All of this monster in the bunker" : "As many as you have and can afford to fit",
      value: () => count,
      set,
      fill: () => set(row.max()),
      commit: () => rewrite(true),
    });
    if (row.taking) stepper.fill.textContent = "All";
    const rewrite = (force = false) => {
      const max = row.max();
      count = Math.min(count, max);
      const reason = blocked();
      const disabled = issuing || ctx.pending() || reason !== null || cancelConfirmation !== null;
      stepper.sync({ value: count, max, disabled, rewrite: force || document.activeElement !== stepper.input });
      action.disabled = disabled || count === 0;
      if (reason) action.title = reason;
      else action.removeAttribute("title");
      action.replaceChildren(label);
      if (row.putty && count > 0) action.append(" · ", resourceAmount("r3", formatAmount(row.putty(count))));
    };
    controls.append(stepper.element, action);
    item.append(controls);
    steppers.push(stepper);
    syncRows.push(rewrite);
    return item;
  }

  function clearRows(): void {
    cancelConfirmation = null;
    for (const stepper of steppers.splice(0)) stepper.destroy();
    syncRows.length = 0;
  }

  function render(): void {
    const state = ctx.state();
    const tile = state.yard;
    if (!tile?.mine) return;
    const bunkers = ctx.yard().buildings.filter(building => building.type === BUNKER_TYPE).sort((a, b) => a.id - b.id);
    const raw = bunkers.find(b => b.id === ctx.building.id)?.raw;
    const garrison = raw?.m;
    const save = monsterLoad(state, tile, garrison && typeof garrison === "object" ? Object.keys(garrison) : []);
    const bunker = bunkerState(save, ctx.building.id);
    const juicer = juicerStatus(save);
    const snapshot = JSON.stringify([bunker, juicer, save.monsters.housed, bunkers.map(b => b.id), blocked()]);
    if (key === snapshot) { sync(); return; }
    key = snapshot;
    clearRows();
    pick.replaceChildren();
    pick.hidden = bunkers.length < 2;
    if (!pick.hidden) {
      bunkers.forEach((b, index) => {
        const on = b.id === ctx.building.id;
        const button = press(`bunker-switch__option${on ? " bunker-switch__option--on" : ""}`, `Bunker ${index + 1}`,
          () => { if (!on) ctx.open(MonstersTabId.BUNKER, { buildingId: b.id }); });
        button.setAttribute("aria-pressed", String(on));
        pick.append(button);
      });
    }
    if (!bunker) {
      panel.replaceChildren(el("p", "bunker__note", "This Monster Bunker is gone."));
      return;
    }
    const { contents, capacity, used } = bunker;
    const figures = el("p", "bunker__figures");
    figures.append(el("strong", "", `${formatAmount(used)} / ${formatAmount(capacity)}`), " space used");
    const bar = el("div", "monsters-bar bunker__bar");
    bar.classList.toggle("monsters-bar--full", capacity > 0 && used >= capacity);
    bar.setAttribute("role", "meter");
    bar.setAttribute("aria-label", "Bunker space used");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(Math.max(capacity, 1)));
    bar.setAttribute("aria-valuenow", String(Math.min(used, capacity)));
    bar.setAttribute("aria-valuetext", `${formatAmount(used)} of ${formatAmount(capacity)}`);
    const fill = el("div", "monsters-bar__fill");
    fill.style.width = `${capacity ? Math.min(100, 100 * used / capacity) : 0}%`;
    bar.append(fill);
    const room = el("div", "bunker__room");
    room.append(figures, bar);
    const from = el("div", "bunker__part bunker__part--in");
    const fromList = el("ul", "bunker__list");
    fromList.setAttribute("aria-label", "Monsters to put in");
    const rows = fillRows(save, "housing");
    const reason = blocked();
    const words = reason ?? (rows.length
      ? "From this yard's housing. Costs half the hatch cost in Putty. No way back to housing."
      : "None of this yard's housed monsters can go in a bunker. Hatch some first.");
    from.append(el("h4", "bunker__heading", "Put monsters in"), el("p", "bunker__note", words));
    for (const { available, each, monster } of rows) {
      const id = monster.id;
      const price = (hatchCost(id, maxTrainingLevel(id)) ?? 0) * BUNKER_PUTTY_RATE;
      const room = each > 0 ? Math.floor(Math.max(0, capacity - used) / each) : Infinity;
      fromList.append(renderRow({
        id, name: monster.name, held: contents[id] ?? 0, taking: false,
        sub: `${formatAmount(available ?? 0)} housed · ${formatAmount(each)} space`,
        max: () => Math.min(available ?? 0, room, price ? Math.ceil((ctx.state().resources.r3 + 1) / price) - 1 : Infinity),
        putty: count => bunkerPutty(save, id, count),
      }));
    }
    if (rows.length) from.append(fromList);
    else if (!reason) from.append(press("btn", "Hatch monsters", () => ctx.open(MonstersTabId.HATCH)));
    const inside = el("div", "bunker__part bunker__part--out");
    const insideList = el("ul", "bunker__list");
    insideList.setAttribute("aria-label", "Monsters in the bunker");
    const monsters = Object.keys(contents).flatMap(id => monsterEntry(id) ?? []).sort(compareListOrder);
    inside.append(el("h4", "bunker__heading", "In the bunker"), el("p", "bunker__note", monsters.length
      ? takingOutText(juicer, monsters.map(({ id }) => id))
      : "The bunker is empty."));
    for (const { id, name } of monsters) {
      const held = contents[id]!;
      insideList.append(renderRow({
        id, name, held, taking: true, max: () => held,
        sub: `${formatAmount(held)} inside · ${formatAmount(spaceEach(save, id) * held)} space`,
        ...(juicer.ok && !isInfernoMonster(id) && { goo: (count: number) => juiceGoo(save, id, count, juicer.rate) }),
      }));
    }
    if (monsters.length) inside.append(insideList);
    panel.replaceChildren(room, from, inside);
    sync();
  }

  return {
    element, show: render, update: render, tick: sync,
    destroy: () => { destroyed = true; clearRows(); stopFade(); element.remove(); },
  };
}
