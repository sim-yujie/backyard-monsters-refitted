// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackRoster, AttackTarget } from "@/game/attack/attackTarget";
import { AUTO_LOAD_KEY, Bucket, LAST_ARMY_KEY_PREFIX } from "@/game/attack/bucket";
import { bucketCost, flingerPayload } from "@/game/combat/rules";
import {
  ArmyPanel,
  HOLD_DELAY_MS,
  HOLD_FAST_MS,
  HOLD_START_MS,
  monsterName,
  championName,
  ONE_CHAMPION_TITLE,
} from "./ArmyPanel";

/**
 * The army panel (`docs/design/attack-flow.md` §F2, §4.6): a row per housed
 * type in roster order with the monster's name and level, `+`/`-` that step
 * once on a press and keep stepping while held, a number box that takes a
 * typed figure and the arrow keys, one champion at a time, and a capacity bar
 * that follows Fill all.
 */

// Resolved from the module's path string rather than `new URL(..., import.meta.url)`:
// under jsdom the global URL is jsdom's own class, which Node's fileURLToPath refuses.
const sandbox = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "../../../test/fixtures/baseload-sandbox-yard.json"),
    "utf8",
  ),
) as BaseLoadResponse;

/**
 * A roster from its parts. Asserted rather than typed so the fixture survives
 * the roster gaining fields the panel does not read (sources, siege).
 */
const rosterOf = (over: Partial<AttackRoster>): AttackRoster =>
  ({
    monsters: { C1: 30 },
    levels: {},
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    sources: [],
    siege: null,
    ...over,
  }) as AttackRoster;

const sandboxRoster = (): AttackRoster => {
  const housed = (sandbox.monsters?.housed ?? {}) as Record<string, number>;
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(sandbox.academy ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }
  return rosterOf({
    monsters: housed,
    levels,
    champions: sandbox.champion ?? [],
    flingerLevel: 4,
    catapultLevel: 1,
  });
};

const towerYard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const sessionWith = (roster: AttackRoster): AttackSession => {
  const target: AttackTarget = {
    baseid: "3502",
    kind: "wild",
    cell: { col: 241, row: 208 },
    name: "Kozu",
    roster,
  };
  const session = new AttackSession({ target, seed: 1 });
  session.load(towerYard());
  session.start();
  return session;
};

const panels: ArmyPanel[] = [];

afterEach(() => {
  while (panels.length > 0) panels.pop()?.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});

interface Fixture {
  readonly session: AttackSession;
  readonly bucket: Bucket;
  readonly panel: ArmyPanel;
}

const mount = (roster: AttackRoster = sandboxRoster()): Fixture => {
  const session = sessionWith(roster);
  const bucket = new Bucket(session, { storage: null, playerKey: "test" });
  const panel = new ArmyPanel(bucket).mount(document.body);
  panels.push(panel);
  return { session, bucket, panel };
};

const rows = (panel: ArmyPanel): HTMLElement[] => [
  ...panel.element.querySelectorAll<HTMLElement>(".attack-army__row"),
];

const rowFor = (panel: ArmyPanel, id: string): HTMLElement => {
  const row = rows(panel).find((candidate) => candidate.dataset["id"] === id);
  if (!row) throw new Error(`no row ${id}`);
  return row;
};

const control = <T extends HTMLElement>(row: HTMLElement, selector: string): T => {
  const element = row.querySelector<T>(selector);
  if (!element) throw new Error(`no ${selector}`);
  return element;
};

const pointer = (element: HTMLElement, type: string): void => {
  element.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1 }),
  );
};

const key = (element: HTMLElement, name: string): void => {
  element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
};

const radios = (panel: ArmyPanel): HTMLInputElement[] => [
  ...panel.element.querySelectorAll<HTMLInputElement>(".attack-army__champion-pick"),
];

describe("ArmyPanel rows", () => {
  it("draws one row per housed type in roster order, named and levelled", () => {
    const { panel } = mount();
    expect(rows(panel).map((row) => row.dataset["id"])).toEqual(["C14", "C15"]);
    const teratorn = rowFor(panel, "C14");
    expect(control(teratorn, ".attack-army__name").textContent).toBe("Teratorn");
    expect(control(teratorn, ".attack-army__level").textContent).toBe("L6");
    expect(control(teratorn, ".attack-army__housed").textContent).toBe("25 housed");
    expect(control<HTMLInputElement>(teratorn, ".attack-army__count").value).toBe("0");
    expect(control<HTMLImageElement>(teratorn, ".attack-army__icon img").getAttribute("src")).toBe(
      "/portraits/C14-icon.webp",
    );
    expect(control(rowFor(panel, "C15"), ".attack-army__name").textContent).toBe("Zafreeti");
  });

  it("falls back from the painting to the server's icon, then to a letter", () => {
    const { panel } = mount();
    const box = control(rowFor(panel, "C14"), ".attack-army__icon");
    const image = control<HTMLImageElement>(box, "img");
    image.dispatchEvent(new Event("error"));
    expect(image.getAttribute("src")).toBe("/assets/monsters/C14-small.png");
    expect(box.classList.contains("attack-army__icon--missing")).toBe(false);
    image.dispatchEvent(new Event("error"));
    expect(box.querySelector("img")).toBeNull();
    expect(box.classList.contains("attack-army__icon--missing")).toBe(true);
    expect(box.textContent).toBe("T");
  });

  it("knows the names, and falls back to the id", () => {
    expect(monsterName("C1")).toBe("Pokey");
    expect(monsterName("IC5")).toBe("Balthazar");
    expect(monsterName("C999")).toBe("C999");
    expect(championName(5)).toBe("Krallen");
    expect(championName(3)).toBe("Fomor");
    // Krampus is wild, out of the ownable table, and still has his name (B10-29).
    expect(championName(6)).toBe("Krampus");
    expect(championName(9)).toBe("G9");
  });

  it("steps once on a click of plus or minus, never below zero", () => {
    const { panel, bucket } = mount();
    const row = rowFor(panel, "C14");
    const plus = control<HTMLButtonElement>(row, ".attack-army__step--plus");
    const minus = control<HTMLButtonElement>(row, ".attack-army__step--minus");
    expect(minus.disabled).toBe(true);
    plus.click();
    plus.click();
    expect(bucket.count("C14")).toBe(2);
    expect(control<HTMLInputElement>(row, ".attack-army__count").value).toBe("2");
    expect(minus.disabled).toBe(false);
    minus.click();
    minus.click();
    expect(bucket.count("C14")).toBe(0);
    expect(minus.disabled).toBe(true);
  });

  it("keeps stepping while plus is held, faster the longer it is held", () => {
    vi.useFakeTimers();
    // Three hundred Pokeys: enough headroom that the ceiling never interrupts.
    const { panel, bucket } = mount(rosterOf({ monsters: { C1: 300 } }));
    const plus = control<HTMLButtonElement>(rowFor(panel, "C1"), ".attack-army__step--plus");

    pointer(plus, "pointerdown");
    expect(bucket.count("C1")).toBe(1);
    vi.advanceTimersByTime(HOLD_DELAY_MS - 1);
    expect(bucket.count("C1")).toBe(1);
    vi.advanceTimersByTime(1);
    expect(bucket.count("C1")).toBe(2);
    vi.advanceTimersByTime(HOLD_START_MS);
    expect(bucket.count("C1")).toBe(3);

    // Well past two seconds, every repeat is at the fast rate.
    vi.advanceTimersByTime(3000);
    const before = bucket.count("C1");
    expect(before).toBeGreaterThan(20);
    vi.advanceTimersByTime(HOLD_FAST_MS * 5);
    expect(bucket.count("C1")).toBe(before + 5);

    pointer(plus, "pointerup");
    const released = bucket.count("C1");
    vi.advanceTimersByTime(2000);
    expect(bucket.count("C1")).toBe(released);
  });

  it("stops a hold when the pointer leaves or is cancelled, and stops at the ceiling", () => {
    vi.useFakeTimers();
    const { panel, bucket } = mount();
    const plus = control<HTMLButtonElement>(rowFor(panel, "C15"), ".attack-army__step--plus");

    pointer(plus, "pointerdown");
    vi.advanceTimersByTime(HOLD_DELAY_MS);
    expect(bucket.count("C15")).toBe(2);
    expect(plus.disabled).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(bucket.count("C15")).toBe(2);
    pointer(plus, "pointercancel");

    const minus = control<HTMLButtonElement>(rowFor(panel, "C15"), ".attack-army__step--minus");
    pointer(minus, "pointerdown");
    expect(bucket.count("C15")).toBe(1);
    pointer(minus, "pointerleave");
    vi.advanceTimersByTime(5000);
    expect(bucket.count("C15")).toBe(1);
  });

  it("takes a typed figure, clamps it, and rewrites the box on change", () => {
    const { panel, bucket } = mount();
    const input = control<HTMLInputElement>(rowFor(panel, "C14"), ".attack-army__count");
    input.value = "12";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(bucket.count("C14")).toBe(12);

    input.value = "999";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(bucket.count("C14")).toBe(25);
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(input.value).toBe("25");

    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(bucket.count("C14")).toBe(25);
  });

  it("steps by one on the arrows and ten on page up and down", () => {
    const { panel, bucket } = mount();
    const input = control<HTMLInputElement>(rowFor(panel, "C14"), ".attack-army__count");
    key(input, "ArrowUp");
    key(input, "ArrowUp");
    expect(bucket.count("C14")).toBe(2);
    key(input, "PageUp");
    expect(bucket.count("C14")).toBe(12);
    key(input, "ArrowDown");
    expect(bucket.count("C14")).toBe(11);
    key(input, "PageDown");
    key(input, "PageDown");
    expect(bucket.count("C14")).toBe(0);
    expect(input.value).toBe("0");
  });

  it("fills one row with its own Fill", () => {
    const { panel, bucket } = mount();
    const row = rowFor(panel, "C14");
    const fill = control<HTMLButtonElement>(row, ".attack-army__fill");
    fill.click();
    expect(bucket.count("C14")).toBe(25);
    expect(fill.disabled).toBe(true);
    expect(bucket.count("C15")).toBe(0);
  });

  it("stops Fill at the payload, not the housing, when the housing is larger", () => {
    const { panel, bucket } = mount(rosterOf({ monsters: { C19: 20 } }));
    control<HTMLButtonElement>(rowFor(panel, "C19"), ".attack-army__fill").click();
    const unit = bucketCost({ C19: 1 }, {});
    expect(bucket.count("C19")).toBe(Math.floor(flingerPayload() / unit));
    expect(panel.element.querySelector(".attack-army__meter--full")).not.toBeNull();
  });
});

describe("ArmyPanel capacity bar", () => {
  it("shows cost against payload and follows Fill all", () => {
    const { panel, bucket } = mount();
    expect(panel.capacityText).toBe("0 / 2,250");
    const meter = control(panel.element, ".attack-army__meter");
    expect(meter.getAttribute("aria-valuemax")).toBe("2250");

    control<HTMLButtonElement>(panel.element, ".attack-army__fill-all").click();
    const cost = bucketCost({ C14: 25, C15: 2 }, sandboxRoster().levels);
    expect(bucket.cost()).toBe(cost);
    expect(panel.capacityText).toBe(`${cost.toLocaleString("en-US")} / 2,250`);
    expect(meter.getAttribute("aria-valuenow")).toBe(String(cost));
    expect(control(panel.element, ".attack-army__meter-fill").style.width).toBe(
      `${((cost / 2250) * 100).toFixed(1)}%`,
    );
    expect(control<HTMLButtonElement>(panel.element, ".attack-army__fill-all").disabled).toBe(true);
  });

  it("is the Attack Force in a Moloch tribe attack, over the server's Housing Bunker load (Inferno WP 2.10)", () => {
    const session = sessionWith({ ...sandboxRoster(), flingCapacity: 780 });
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const panel = new ArmyPanel(bucket, { title: "Attack Force" }).mount(document.body);
    panels.push(panel);
    expect(control(panel.element, ".panel__title").textContent).toBe("Attack Force");
    expect(panel.capacityText).toBe("0 / 780");
    const meter = control(panel.element, ".attack-army__meter");
    expect(meter.getAttribute("aria-label")).toBe("Attack Force capacity");
    expect(meter.getAttribute("aria-valuemax")).toBe("780");
  });

  it("is the Army otherwise", () => {
    const { panel } = mount();
    expect(control(panel.element, ".panel__title").textContent).toBe("Army");
    expect(control(panel.element, ".attack-army__meter").getAttribute("aria-label")).toBe("Flinger capacity");
  });

  it("empties on Clear", () => {
    const { panel, bucket } = mount();
    const clear = control<HTMLButtonElement>(panel.element, ".attack-army__clear");
    expect(clear.disabled).toBe(true);
    control<HTMLButtonElement>(panel.element, ".attack-army__fill-all").click();
    expect(clear.disabled).toBe(false);
    clear.click();
    expect(bucket.isEmpty()).toBe(true);
    expect(panel.capacityText).toBe("0 / 2,250");
  });
});

describe("ArmyPanel champion", () => {
  it("lists every champion and picks Krallen beside one ordinary champion", () => {
    const { panel, bucket } = mount();
    const [krallen, fomor] = radios(panel);
    if (!krallen || !fomor) throw new Error("two champions expected");
    expect(krallen.value).toBe("5");
    expect(fomor.value).toBe("3");
    expect(krallen.closest("label")?.querySelector(".attack-army__name")?.textContent).toBe(
      "Krallen",
    );

    krallen.click();
    expect(bucket.champion()).toEqual({ t: 5, l: 5, s: "hybrid" });
    expect(krallen.checked).toBe(true);
    fomor.click();
    expect(bucket.champion()).toEqual({ t: 3, l: 6, s: "hybrid" });
    expect(bucket.composition().second).toEqual({ t: 5, l: 5, s: "hybrid" });
    expect(fomor.checked).toBe(true);
    expect(krallen.checked).toBe(true);
  });

  it("shows each champion's painting at its level: Krallen's one, Fomor's level 6", () => {
    const { panel } = mount();
    const [krallen, fomor] = radios(panel);
    const icon = (radio: HTMLInputElement | undefined): string | null | undefined =>
      radio?.closest("label")?.querySelector(".attack-army__icon img")?.getAttribute("src");
    expect(icon(krallen)).toBe("/portraits/G5-icon.webp");
    expect(icon(fomor)).toBe("/portraits/G3-L6-icon.webp");
  });

  it("un-picks with a second click on the picked one", () => {
    const { panel, bucket } = mount();
    const [krallen] = radios(panel);
    if (!krallen) throw new Error("a champion expected");
    krallen.click();
    expect(bucket.champion()?.t).toBe(5);
    krallen.click();
    expect(bucket.champion()).toBeNull();
    expect(krallen.checked).toBe(false);
  });

  it("disables a hurt champion and says why", () => {
    const roster = sandboxRoster();
    const { panel } = mount({
      ...roster,
      champions: [{ ...roster.champions[0]!, hp: 0 }, roster.champions[1]!],
    });
    const [hurt, fine] = radios(panel);
    expect(hurt?.disabled).toBe(true);
    expect(hurt?.closest("label")?.querySelector(".attack-army__note")?.textContent).toBe("Hurt");
    expect(fine?.disabled).toBe(false);
  });

  it("leaves out a champion frozen in the Chamber (owner, 18 Nov 2026)", () => {
    const roster = sandboxRoster();
    const { panel } = mount({
      ...roster,
      champions: [{ ...roster.champions[0]!, status: 1 }, roster.champions[1]!],
    });
    const listed = radios(panel);
    expect(listed.map((radio) => radio.value)).toEqual([String(roster.champions[1]!.t)]);
    expect(panel.element.querySelector<HTMLElement>(".attack-army__champions")?.hidden).toBe(false);
  });

  it("still lists a juiced champion, greyed out as Away: only frozen ones are left out", () => {
    const roster = sandboxRoster();
    const { panel } = mount({
      ...roster,
      champions: [{ ...roster.champions[0]!, status: 2 }, roster.champions[1]!],
    });
    const [juiced] = radios(panel);
    expect(radios(panel)).toHaveLength(2);
    expect(juiced?.disabled).toBe(true);
    expect(juiced?.closest("label")?.querySelector(".attack-army__note")?.textContent).toBe("Away");
  });

  it("hides the whole Champion section when every champion is frozen", () => {
    const roster = sandboxRoster();
    const { panel } = mount({
      ...roster,
      champions: roster.champions.map((champion) => ({ ...champion, status: 1 })),
    });
    expect(radios(panel)).toHaveLength(0);
    expect(panel.element.querySelector<HTMLElement>(".attack-army__champions")?.hidden).toBe(true);
  });

  it("offers Retreat on a champion's row while it is on the field (#222)", () => {
    const session = sessionWith(sandboxRoster());
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const recalled: number[] = [];
    const panel = new ArmyPanel(bucket, { onRetreatChampion: (t) => recalled.push(t) }).mount(
      document.body,
    );
    panels.push(panel);
    const retreat = panel.retreatFor(3);
    expect(retreat?.hidden).toBe(true);
    panel.setChampionsOnField([3]);
    expect(retreat?.hidden).toBe(false);
    expect(panel.retreatFor(5)?.hidden).toBe(true);
    retreat?.click();
    expect(recalled).toEqual([3]);
    // The click calls it back; it does not pick the champion for the next drop.
    expect(bucket.champion()).toBeNull();
    panel.setChampionsOnField([]);
    expect(retreat?.hidden).toBe(true);
  });

  it("shows a flung champion's health as it fights, not as it came (bug #110)", () => {
    const session = sessionWith(sandboxRoster());
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const panel = new ArmyPanel(bucket).mount(document.body);
    panels.push(panel);
    const came = bucket.champions().find((champion) => champion.t === 3)!.hp;
    const other = panel.healthTextFor(5);
    expect(panel.healthTextFor(3)).toBe(`${came.toLocaleString("en-US")} hp`);
    panel.setChampionsHealth({ 3: 1234 });
    expect(panel.healthTextFor(3)).toBe("1,234 hp");
    // A champion not flung keeps the health it came with.
    expect(panel.healthTextFor(5)).toBe(other);
    // A sliver left is not shown as none; a death is.
    panel.setChampionsHealth({ 3: 0.4 });
    expect(panel.healthTextFor(3)).toBe("1 hp");
    panel.setChampionsHealth({ 3: 0 });
    expect(panel.healthTextFor(3)).toBe("0 hp");
  });

  it("takes Retreat away once the attack is over, with the champion still out (#308)", () => {
    const session = sessionWith(sandboxRoster());
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const panel = new ArmyPanel(bucket, { onRetreatChampion: () => {} }).mount(document.body);
    panels.push(panel);
    panel.setChampionsOnField([3]);
    expect(panel.retreatFor(3)?.hidden).toBe(false);
    session.retreat();
    expect(panel.retreatFor(3)?.hidden).toBe(true);
  });

  it("offers each ordinary champion a Mode: the one its save remembers, else Hybrid (#220)", () => {
    const roster = sandboxRoster();
    const remembered = rosterOf({
      ...roster,
      champions: roster.champions.map((entry) =>
        entry.t === 3 ? { ...entry, s: "defensive" } : entry,
      ),
    });
    const session = sessionWith(remembered);
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const picked: Array<[number, string]> = [];
    const panel = new ArmyPanel(bucket, {
      onStanceChange: (t, stance) => picked.push([t, stance]),
    }).mount(document.body);
    panels.push(panel);

    const fomor = panel.stanceFor(3);
    if (!fomor) throw new Error("a Mode picker expected");
    expect([...fomor.options].map((option) => option.textContent)).toEqual([
      "Offensive",
      "Hybrid",
      "Defensive",
    ]);
    expect(fomor.getAttribute("aria-label")).toBe(`${championName(3)}'s Mode`);
    expect(fomor.closest(".attack-army__champion")?.querySelector(".attack-army__mode-label")?.textContent).toBe(
      "Mode",
    );
    expect(fomor.value).toBe("defensive");
    // The radio is named by the champion, not by the picker inside its row.
    const radio = fomor.closest(".attack-army__champion")?.querySelector("input[type=checkbox]");
    const by = (radio?.getAttribute("aria-labelledby") ?? "").split(" ")[0] ?? "";
    expect(document.getElementById(by)?.textContent).toContain(championName(3));
    expect(document.getElementById(by)?.textContent).not.toContain("Mode");
    // A Mode the panel does not know is read as Hybrid.
    const unknown = rosterOf({
      ...roster,
      champions: roster.champions.map((entry) => (entry.t === 3 ? { ...entry, s: "berserk" } : entry)),
    });
    const other = new ArmyPanel(new Bucket(sessionWith(unknown), { storage: null, playerKey: "test" })).mount(
      document.body,
    );
    panels.push(other);
    expect(other.stanceFor(3)?.value).toBe("hybrid");

    fomor.value = "offensive";
    fomor.dispatchEvent(new Event("change"));
    fomor.click();
    expect(picked).toEqual([[3, "offensive"]]);
    expect(bucket.stance(3)).toBe("offensive");
    // Using the picker does not pick the champion for the next drop.
    expect(bucket.champion()).toBeNull();

    // The pick rides with the champion into the fling.
    bucket.pickChampion(3);
    const event = session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    expect(event.champion).toMatchObject({ t: 3, s: "offensive" });
  });

  it("gives Krallen no Mode: no picker on her row, none in her fling, the other champion keeps his (patch 8.7)", () => {
    const roster = sandboxRoster();
    // Her save may still remember a Mode from before.
    const remembered = rosterOf({
      ...roster,
      champions: roster.champions.map((entry) => (entry.t === 5 ? { ...entry, s: "offensive" } : entry)),
    });
    const session = sessionWith(remembered);
    const bucket = new Bucket(session, { storage: null, playerKey: "test" });
    const panel = new ArmyPanel(bucket).mount(document.body);
    panels.push(panel);

    const krallenRow = panel.element.querySelector<HTMLElement>('.attack-army__champion[data-t="5"]');
    const fomorRow = panel.element.querySelector<HTMLElement>('.attack-army__champion[data-t="3"]');
    expect(krallenRow).not.toBeNull();
    expect(panel.stanceFor(5)).toBeNull();
    expect(krallenRow?.querySelector(".attack-army__mode")).toBeNull();
    expect(krallenRow?.querySelector("select")).toBeNull();
    expect(fomorRow?.querySelector(".attack-army__mode-select")).not.toBeNull();
    // Locking and unlocking the pickers passes her row by.
    panel.setChampionsOnField([5]);
    panel.setChampionsOnField([]);

    // Fielded beside Fomor in Offensive: his Mode rides along, hers never does.
    panel.stanceFor(3)!.value = "offensive";
    panel.stanceFor(3)!.dispatchEvent(new Event("change"));
    bucket.pickChampion(3);
    bucket.pickChampion(5);
    const { champion, second } = bucket.composition();
    if (!champion || !second) throw new Error("both champions picked");
    const fomorFling = session.appendFling({ x: 100, y: 100, monsters: {}, champion });
    const krallenFling = session.appendFling({ x: 120, y: 100, monsters: {}, champion: second });
    expect(fomorFling.champion).toMatchObject({ t: 3, s: "offensive" });
    expect(krallenFling.champion?.t).toBe(5);
    expect(krallenFling.champion).not.toHaveProperty("s");
    expect(session.flingLog().events.at(-1)).not.toHaveProperty("champion.s");
  });

  it("locks a champion's Mode while it is on the field (#220)", () => {
    const { panel } = mount();
    const fomor = panel.stanceFor(3);
    expect(fomor?.disabled).toBe(false);
    panel.setChampionsOnField([3]);
    expect(fomor?.disabled).toBe(true);
    expect(panel.stanceFor(5)).toBeNull();
    panel.setChampionsOnField([]);
    expect(fomor?.disabled).toBe(false);
  });

  it("leaves the pick alone on a tap on the Mode word or its picker", () => {
    const { panel, bucket } = mount();
    const row = panel.stanceFor(3)?.closest<HTMLElement>(".attack-army__champion");
    row?.querySelector<HTMLElement>(".attack-army__mode-label")?.click();
    panel.stanceFor(3)?.click();
    expect(bucket.isPicked(3)).toBe(false);
    row?.querySelector<HTMLElement>(".attack-army__name")?.click();
    expect(bucket.isPicked(3)).toBe(true);
  });

  it("has no Retreat button without a way to call a champion back", () => {
    const { panel } = mount();
    expect(panel.retreatFor(3)).toBeNull();
  });

  it("keeps Krallen pickable after Fomor is dropped (#74)", () => {
    const { panel, bucket, session } = mount();
    const [krallen, fomor] = radios(panel);
    if (!krallen || !fomor) throw new Error("two champions expected");
    fomor.click();
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();

    const note = (radio: HTMLInputElement) =>
      radio.closest("label")?.querySelector(".attack-army__note")?.textContent;
    expect(fomor.disabled).toBe(true);
    expect(note(fomor)).toBe("Already sent");
    expect(krallen.disabled).toBe(false);
    expect(note(krallen)).toBe("");
    krallen.click();
    expect(bucket.champion()).toEqual({ t: 5, l: 5, s: "hybrid" });

    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
    expect(krallen.disabled).toBe(true);
    expect(note(krallen)).toBe("Already sent");
  });

  it("greys a second ordinary champion with the one-champion reason", () => {
    const roster = sandboxRoster();
    const fomor = roster.champions.find((entry) => entry.t === 3)!;
    const { panel } = mount({ ...roster, champions: [fomor, { ...fomor, t: 1, l: 1 }] });
    const [first, second] = radios(panel);
    expect(first?.disabled).toBe(false);
    expect(second?.disabled).toBe(true);
    const label = second?.closest("label");
    expect(label?.querySelector(".attack-army__note")?.textContent).toBe("One champion per attack");
    expect(label?.title).toBe(ONE_CHAMPION_TITLE);
    expect(label?.classList.contains("attack-army__champion--unavailable")).toBe(true);
  });

  it("lays a champion's note out on its own line under the name (#81)", () => {
    // jsdom does no layout, so the rule itself is what is pinned: the row is
    // a grid whose second line is the note, under the label, not beside it.
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../styles/attack.css"),
      "utf8",
    );
    const rule = /\n\.attack-army__champion \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("display: grid");
    expect(rule).toMatch(/"pick icon label"\s*"pick icon note"\s*"pick mode mode"/);

    const { panel } = mount();
    const childrenOf = (t: number) =>
      [...(panel.element.querySelector(`.attack-army__champion[data-t="${t}"]`)?.children ?? [])].map(
        (child) => child.className,
      );
    expect(childrenOf(3)).toEqual([
      "attack-army__champion-pick",
      "attack-army__icon",
      "attack-army__label",
      "attack-army__note",
      "attack-army__mode",
    ]);
    // Krallen has no Mode (patch 8.7): her third grid line stays empty.
    expect(childrenOf(5)).toEqual([
      "attack-army__champion-pick",
      "attack-army__icon",
      "attack-army__label",
      "attack-army__note",
    ]);
  });

  it("fills a ticked box solid, its tick not covered by the rim's art (owner, 19 Dec 2026)", () => {
    // jsdom paints nothing, so the rule is what is pinned: the ticked box's
    // rim is drawn without `fill` (the art's dark middle hid the tick) and a
    // solid colour sits under the tick.
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../styles/attack.css"),
      "utf8",
    );
    const rule =
      /\n\.kit :is\(\.attack-army__auto-load input, \.attack-army__champion-pick\):checked \{([^}]*)\}/.exec(
        css,
      )?.[1] ?? "";
    expect(rule).toMatch(/border-image: var\(--kit-slot-on\)[^;]*;/);
    expect(/border-image:[^;]*\bfill\b/.test(rule)).toBe(false);
    expect(rule).toContain("linear-gradient(");
  });

  it("wraps the health under a champion's name rather than cut the name short", () => {
    // The Classic frame left "Kr…" and "Fo…": the label must wrap, its gap
    // must not open a blank line between the wrapped parts, and the Mode
    // picker must narrow with its row rather than run past the group's edge.
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../styles/attack.css"),
      "utf8",
    );
    const label = /\n\.attack-army__label \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(label).toContain("flex-wrap: wrap");
    expect(label).toMatch(/gap: 0 /);
    const select = /\n\.attack-army__mode-select \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(select).toContain("min-width: 0");

    const { panel } = mount();
    const names = [...panel.element.querySelectorAll(".attack-army__champion .attack-army__name")];
    expect(names.map((name) => name.textContent)).toEqual(["Krallen", "Fomor"]);
  });

  it("hides the group when the attacker owns no champion", () => {
    const { panel } = mount({ ...sandboxRoster(), champions: [] });
    expect(panel.element.querySelector<HTMLElement>(".attack-army__champions")?.hidden).toBe(true);
  });

  describe("Krallen's Krallen Hunt loot aura (owner, 13 Nov 2026)", () => {
    /** The tower yard's load clock (`towerYard`). */
    const NOW = 1_700_000_000;
    const withKrallen = (krallen: Record<string, unknown>): AttackRoster => {
      const roster = sandboxRoster();
      return {
        ...roster,
        champions: roster.champions.map((one) => (one.t === 5 ? { ...one, ...krallen } : one)),
      } as AttackRoster;
    };
    const krallenRow = (panel: ArmyPanel) =>
      panel.element.querySelector<HTMLElement>(".attack-army__champion[data-t='5']")!;

    it("while it runs: the green glow and how much more her neighbours loot", () => {
      const { panel } = mount(withKrallen({ l: 4, la: NOW + 86_400 }));
      const row = krallenRow(panel);
      expect(row.querySelector(".attack-army__aura")?.textContent).toBe("up to x2.8");
      expect(row.querySelector(".attack-army__icon--aura")).not.toBeNull();
      expect(panel.element.querySelector(".attack-army__champion[data-t='4'] .attack-army__aura")).toBeNull();
    });

    it("at levels 1 and 2 too (levels 1-2 added 15 Nov 2026)", () => {
      expect(krallenRow(mount(withKrallen({ l: 1, la: NOW + 86_400 })).panel).querySelector(".attack-army__aura")?.textContent).toBe(
        "up to x1.4",
      );
      expect(krallenRow(mount(withKrallen({ l: 2, la: NOW + 86_400 })).panel).querySelector(".attack-army__aura")?.textContent).toBe(
        "up to x1.7",
      );
    });

    it("none without the claim, or once it has run out", () => {
      for (const krallen of [{ l: 5 }, { l: 5, la: NOW }, { l: 1 }]) {
        const { panel } = mount(withKrallen(krallen));
        expect(krallenRow(panel).querySelector(".attack-army__aura")).toBeNull();
        expect(krallenRow(panel).querySelector(".attack-army__icon--aura")).toBeNull();
      }
    });

    it("the fling log carries the page's `aura` while it runs (the server stamps its own)", () => {
      const running = mount(withKrallen({ l: 5, la: NOW + 86_400 }));
      running.session.appendFling({ x: 100, y: 100, monsters: {}, champion: { t: 5, l: 5 } });
      expect(running.session.flingLog().events.at(-1)).toMatchObject({ champion: { t: 5, aura: true } });
      const none = mount(withKrallen({ l: 5 }));
      none.session.appendFling({ x: 100, y: 100, monsters: {}, champion: { t: 5, l: 5 } });
      expect((none.session.flingLog().events.at(-1) as { champion?: { aura?: boolean } }).champion?.aura).toBeUndefined();
    });
  });
});

describe("ArmyPanel after a drop", () => {
  it("empties every row and the meter, and disables an exhausted row (owner, 13 Nov 2026)", () => {
    const { panel, bucket, session } = mount();
    bucket.setCount("C14", 10);
    bucket.setCount("C15", 2);
    const [krallen] = radios(panel);
    krallen?.click();

    // Send 10 Teratorn and both Zafreeti with the champion.
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();

    const teratorn = rowFor(panel, "C14");
    expect(control<HTMLInputElement>(teratorn, ".attack-army__count").value).toBe("0");
    expect(control<HTMLInputElement>(teratorn, ".attack-army__count").disabled).toBe(false);
    expect(control(teratorn, ".attack-army__note").textContent).toBe("");
    expect(control(teratorn, ".attack-army__housed").textContent).toBe("15 housed");
    expect(panel.element.querySelector(".attack-army__meter")?.getAttribute("aria-valuenow")).toBe("0");
    expect(control(panel.element, ".attack-army__hint").textContent).toBe("Pick monsters, then tap ground");
    expect(control<HTMLButtonElement>(panel.element, ".attack-army__clear").disabled).toBe(true);
    expect(control<HTMLButtonElement>(panel.element, ".attack-army__fill-all").disabled).toBe(false);

    const zafreeti = rowFor(panel, "C15");
    expect(zafreeti.classList.contains("attack-army__row--exhausted")).toBe(true);
    expect(control<HTMLInputElement>(zafreeti, ".attack-army__count").value).toBe("0");
    expect(control<HTMLInputElement>(zafreeti, ".attack-army__count").disabled).toBe(true);
    expect(control<HTMLButtonElement>(zafreeti, ".attack-army__step--plus").disabled).toBe(true);
    expect(control(zafreeti, ".attack-army__note").textContent).toBe("None left");

    // Krallen is on the field: un-picked and no longer pickable. Fomor may
    // still go, since Krallen does not take the one ordinary slot (#74).
    const [sentKrallen, fomor] = radios(panel);
    expect(sentKrallen?.checked).toBe(false);
    expect(sentKrallen?.disabled).toBe(true);
    expect(krallen?.closest("label")?.querySelector(".attack-army__note")?.textContent).toBe(
      "Already sent",
    );
    expect(fomor?.disabled).toBe(false);
    expect(fomor?.checked).toBe(false);
  });

  it("disables everything once the attack ends", () => {
    const { panel, session } = mount();
    session.retreat();
    expect(control<HTMLButtonElement>(panel.element, ".attack-army__fill-all").disabled).toBe(true);
    for (const row of rows(panel)) {
      expect(control<HTMLInputElement>(row, ".attack-army__count").disabled).toBe(true);
      expect(control<HTMLButtonElement>(row, ".attack-army__step--plus").disabled).toBe(true);
    }
    expect(control(panel.element, ".attack-army__hint").textContent).toBe("The attack is over.");
  });
});

describe("ArmyPanel drop hint (less-text job 4)", () => {
  it("asks for monsters while none are set", () => {
    const { panel } = mount();
    expect(control(panel.element, ".attack-army__hint").textContent).toBe("Pick monsters, then tap ground");
  });

  it("shows one tap's drop as pictures and counts, the full words kept for hover and screen readers", () => {
    const { panel, bucket } = mount();
    bucket.setCount("C14", 20);
    bucket.setCount("C15", 2);
    const [krallen] = radios(panel);
    krallen?.click();

    const hint = control(panel.element, ".attack-army__hint");
    const items = [...hint.querySelectorAll(".attack-army__hint-item")];
    // Two monsters, then the champion.
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.querySelector(".attack-army__hint-count")?.textContent ?? "")).toEqual([
      "×20",
      "×2",
      "",
    ]);
    expect(items.every((item) => item.querySelector("img, .attack-army__icon") !== null)).toBe(true);
    expect(hint.querySelector(".attack-army__hint-tap")?.textContent).toBe("Tap ground");
    const words = hint.querySelector(".u-visually-hidden")?.textContent ?? "";
    expect(words).toMatch(/^Tap the yard to drop 20 .+ and 2 .+ with .+\.$/);
    expect(hint.title).toBe(words);
    // Pictures are not read out twice: the words carry them.
    expect(items.every((item) => item.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  it("redraws only when the drop changes", () => {
    const { panel, bucket } = mount();
    bucket.setCount("C14", 3);
    const hint = control(panel.element, ".attack-army__hint");
    const first = hint.querySelector(".attack-army__hint-item");
    bucket.setCount("C14", 3);
    expect(hint.querySelector(".attack-army__hint-item")).toBe(first);
    bucket.setCount("C14", 4);
    expect(hint.querySelector(".attack-army__hint-count")?.textContent).toBe("×4");
  });
});

describe("ArmyPanel last army", () => {
  /** A store like localStorage, in memory. */
  const memoryStorage = (): Storage => {
    const map = new Map<string, string>();
    return {
      length: 0,
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: () => null,
      removeItem: (k: string) => {
        map.delete(k);
      },
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    } as Storage;
  };
  const autoLoadBox = (panel: ArmyPanel): HTMLInputElement =>
    control<HTMLInputElement>(panel.element, ".attack-army__auto-load input");
  const tick = (box: HTMLInputElement, on: boolean): void => {
    box.checked = on;
    box.dispatchEvent(new Event("change"));
  };
  const fling = (session: AttackSession, bucket: Bucket): void => {
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
  };

  it("replaces Load last army with an Auto-load tick box, off by default (owner, 18 Nov 2026)", () => {
    const storage = memoryStorage();
    const panel = new ArmyPanel(new Bucket(sessionWith(sandboxRoster()), { storage, playerKey: "2503" })).mount(
      document.body,
    );
    panels.push(panel);
    expect(panel.element.querySelector(".attack-army__load-last")).toBeNull();
    expect(panel.element.querySelector(".attack-army__auto-load")!.textContent).toBe("Auto-load last army");
    expect(autoLoadBox(panel).checked).toBe(false);
    expect(storage.getItem(AUTO_LOAD_KEY)).toBeNull();
  });

  it("fills the flinger with the last army when ticked, and keeps the tick on this browser", () => {
    const storage = memoryStorage();
    const session = sessionWith(sandboxRoster());
    const first = new Bucket(session, { storage, playerKey: "2503" });
    first.setCount("C14", 7);
    first.saveLast();
    first.clear();

    const panel = new ArmyPanel(first).mount(document.body);
    panels.push(panel);
    tick(autoLoadBox(panel), true);
    expect(panel.inputFor("C14")?.value).toBe("7");
    expect(storage.getItem(AUTO_LOAD_KEY)).toBe("1");

    // The next attack's panel shows it ticked, and starts empty all the same.
    const next = new ArmyPanel(new Bucket(sessionWith(sandboxRoster()), { storage, playerKey: "2503" })).mount(
      document.body,
    );
    panels.push(next);
    expect(autoLoadBox(next).checked).toBe(true);
    expect(next.inputFor("C14")?.value).toBe("0");

    tick(autoLoadBox(next), false);
    expect(storage.getItem(AUTO_LOAD_KEY)).toBeNull();
  });

  it("refills after each fling with the box ticked, and empties as before with it clear", () => {
    const storage = memoryStorage();
    const session = sessionWith(sandboxRoster());
    const bucket = new Bucket(session, { storage, playerKey: "2503" });
    const panel = new ArmyPanel(bucket).mount(document.body);
    panels.push(panel);

    bucket.setCount("C14", 2);
    fling(session, bucket);
    expect(panel.inputFor("C14")?.value).toBe("0");

    tick(autoLoadBox(panel), true);
    expect(panel.inputFor("C14")?.value).toBe("2");
    fling(session, bucket);
    expect(panel.inputFor("C14")?.value).toBe("2");
    expect(bucket.composition()).toEqual({ monsters: { C14: 2 } });
  });

  it("keeps the saved army when a refill was cut short by what is left housed", () => {
    const storage = memoryStorage();
    const session = sessionWith(rosterOf({ monsters: { C1: 10 } }));
    const bucket = new Bucket(session, { storage, playerKey: "2503" });
    const panel = new ArmyPanel(bucket).mount(document.body);
    panels.push(panel);
    tick(autoLoadBox(panel), true);

    bucket.setCount("C1", 4);
    fling(session, bucket); // 6 left: refilled to 4
    expect(bucket.requestedCount("C1")).toBe(4);
    fling(session, bucket); // 2 left: refilled to 2, cut short
    expect(bucket.requestedCount("C1")).toBe(2);
    fling(session, bucket); // the short batch went out unchanged: none left
    expect(bucket.requestedCount("C1")).toBe(0);
    const saved = JSON.parse(storage.getItem(`${LAST_ARMY_KEY_PREFIX}2503`) ?? "{}") as { monsters?: Record<string, number> };
    expect(saved.monsters).toEqual({ C1: 4 });
  });

  it("saves a refilled batch the player changed by hand", () => {
    const storage = memoryStorage();
    const session = sessionWith(rosterOf({ monsters: { C1: 20 } }));
    const bucket = new Bucket(session, { storage, playerKey: "2503" });
    const panel = new ArmyPanel(bucket).mount(document.body);
    panels.push(panel);
    tick(autoLoadBox(panel), true);
    bucket.setCount("C1", 3);
    fling(session, bucket);
    bucket.setCount("C1", 5);
    fling(session, bucket);
    const saved = JSON.parse(storage.getItem(`${LAST_ARMY_KEY_PREFIX}2503`) ?? "{}") as { monsters?: Record<string, number> };
    expect(saved.monsters).toEqual({ C1: 5 });
    expect(bucket.requestedCount("C1")).toBe(5);
  });

  it("hides the box on a Baiter test, which keeps no last army", () => {
    const panel = new ArmyPanel(new Bucket(sessionWith(sandboxRoster()), { storage: null })).mount(document.body);
    panels.push(panel);
    expect(panel.element.querySelector<HTMLElement>(".attack-army__auto-load")!.hidden).toBe(true);
  });
});
