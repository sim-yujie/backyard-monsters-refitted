// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RaidResult, RaidView } from "@/api/raid";
import {
  RaidYardUi,
  frostmawRevealPopup,
  horsePicture,
  raidFrequencyPopup,
  raidResultPopup,
  spottedLine,
  THREAT_HINT,
} from "./RaidScreens";
import { spokenText } from "@/ui/resourceIcon";

/** The raid's screens on the own yard (issue #226 WP4), as the DOM shows them. */

const raid = (over: Partial<RaidView> = {}): RaidView => ({
  id: "r1",
  phase: "warning",
  tribe: "Kozu",
  monsters: { C2: 10, C4: 5, C3: 2, C1: 1 },
  attackAt: 1_000,
  warned: 0,
  ...over,
});

const result = (defended: boolean): RaidResult => ({
  id: "r1",
  tribe: "Kozu",
  at: 1_000,
  defended,
  health: defended ? 0.95 : 0.42,
  stolen: { r1: defended ? 0 : 1_200, r2: 0, r3: defended ? 0 : 300, r4: 0 },
  shiny: defended ? 10 : 0,
  damaged: defended ? [] : [1, 2],
  housedLost: defended ? 0 : 1,
});

const layers = () => {
  const modal = document.createElement("div");
  const content = document.createElement("div");
  document.body.append(modal, content);
  return { modal, content };
};

const buttonNamed = (root: ParentNode, label: string): HTMLButtonElement => {
  const found = [...root.querySelectorAll("button")].find((one) => one.textContent?.includes(label));
  if (!found) throw new Error(`no button "${label}"`);
  return found;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("RaidYardUi", () => {
  const ui = () => {
    const { modal, content } = layers();
    const actions = { onEngage: vi.fn(), onPrepare: vi.fn(), onMap: vi.fn(), notice: vi.fn() };
    return { modal, content, actions, view: new RaidYardUi({ modal, content, ...actions }) };
  };

  it("shows the alert with the tribe, three monster types and the time left, and no way to skip it", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: raid(), secondsLeft: 299 }, null);
    const alert = t.modal.querySelector(".raid-alert")!;
    expect(alert.textContent).toContain("WILD MONSTER ALERT");
    expect(alert.textContent).toContain("Kozu Tribe");
    expect(alert.textContent).toContain("18 wild monsters");
    expect(alert.querySelectorAll(".raid-alert__monster")).toHaveLength(3);
    expect(alert.querySelector(".raid-alert__eta")!.textContent).toBe("4:59");
    // A raid before beta 10, or at threat 0 from one side, shows no threat or sides pill.
    expect(alert.querySelector(".raid-alert__threat")).toBeNull();
    expect(alert.querySelector(".raid-alert__sides")).toBeNull();
    expect(alert.querySelector(".raid-alert__champion")).toBeNull();
    expect(alert.querySelector(".panel__close")).toBeNull();

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(t.modal.querySelector(".raid-alert")).not.toBeNull();

    buttonNamed(alert, "Engage now").click();
    buttonNamed(alert, "Prepare defences").click();
    expect(t.actions.onEngage).toHaveBeenCalledTimes(1);
    expect(t.actions.onPrepare).toHaveBeenCalledTimes(1);
    t.view.destroy();
  });

  it("shows the threat, the sides and a champion leading the cards (beta 10)", () => {
    const t = ui();
    t.view.render(
      { kind: "alert", raid: raid({ threat: 12, sides: 4, champion: { t: 4, l: 3 } }), secondsLeft: 299 },
      null,
    );
    const alert = t.modal.querySelector(".raid-alert")!;
    const threat = alert.querySelector<HTMLButtonElement>(".raid-alert__threat")!;
    expect(threat.textContent).toBe("Threat 12?");
    expect(threat.classList.contains("raid-alert__threat--danger")).toBe(true);
    expect(alert.querySelector(".raid-alert__sides")!.textContent).toBe("4 sides");
    const hint = alert.querySelector<HTMLElement>(".raid-alert__hint")!;
    expect(hint.hidden).toBe(true);
    threat.click();
    expect(hint.hidden).toBe(false);
    expect(threat.getAttribute("aria-expanded")).toBe("true");
    const cards = alert.querySelectorAll(".raid-alert__monster");
    expect(cards).toHaveLength(4);
    expect(cards[0]!.classList.contains("raid-alert__champion")).toBe(true);
    expect(cards[0]!.textContent).toBe("ChampionKorathLv 3");
    // The champion is one more raider; the cards leave out C1, said under them.
    expect(alert.textContent).toContain("19 wild monsters");
    expect(alert.querySelector(".raid-alert__more")!.textContent).toBe("+1 more");
    t.view.destroy();
  });

  it("names Krampus on his champion card, not G6 (B10-29)", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: raid({ champion: { t: 6, l: 6 } }), secondsLeft: 200 }, null);
    const card = t.modal.querySelector(".raid-alert__champion")!;
    expect(card.textContent).toBe("ChampionKrampusLv 6");
    t.view.destroy();
  });

  it("disables the answers while one is on its way", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: raid(), secondsLeft: 200 }, "engage");
    expect(buttonNamed(t.modal, "Engaging").disabled).toBe(true);
    expect(buttonNamed(t.modal, "Prepare defences").disabled).toBe(true);
    t.view.destroy();
  });

  it("swaps the alert for the top bar, with I'm Ready Now while it counts down", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: raid(), secondsLeft: 200 }, null);
    expect(t.modal.querySelectorAll(".alarm-pulse")).toHaveLength(1);
    t.view.render({ kind: "spotted", raid: raid({ warned: 1 }), secondsLeft: 125 }, null);
    expect(t.modal.querySelector(".raid-alert")).toBeNull();
    expect(t.modal.querySelector(".alarm-pulse")).toBeNull();
    const bar = t.content.querySelector(".raid-bar")!;
    expect(bar.textContent).toContain("WILD MONSTERS SPOTTED!");
    // The hourglass and the time (batch 5); the sentence on hover and as the icon's label.
    expect(bar.textContent).toContain("2:05");
    expect(bar.querySelector<HTMLElement>(".raid-bar__line")!.title).toBe("They attack in 2:05");
    buttonNamed(bar, "I'm Ready Now").click();
    expect(t.actions.onEngage).toHaveBeenCalledTimes(1);

    t.view.render({ kind: "due", raid: raid({ warned: 1 }), planner: true }, null);
    expect(bar.textContent).toContain("close the Yard Planner");
    expect(buttonNamed(bar, "I'm Ready Now").hidden).toBe(true);
    t.view.destroy();
    expect(t.content.querySelector(".raid-bar")).toBeNull();
  });

  it("pulses the alarm glow while the alert is up, once, and stops it when the raid starts", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: raid(), secondsLeft: 200 }, null);
    t.view.render({ kind: "alert", raid: raid(), secondsLeft: 199 }, "engage");
    expect(t.modal.querySelectorAll(".alarm-pulse")).toHaveLength(1);
    t.view.render({ kind: "none" }, null);
    expect(t.modal.querySelector(".alarm-pulse")).toBeNull();
  });

  it("locks the yard while a raid is fought elsewhere, with the map still open", () => {
    const t = ui();
    t.view.render({ kind: "locked", raid: raid({ phase: "fighting" }) }, null);
    expect(t.modal.querySelector(".raid-lock")!.textContent).toContain("Kozu Tribe is raiding your yard");
    buttonNamed(t.modal, "Open the map").click();
    expect(t.actions.onMap).toHaveBeenCalled();
    t.view.render({ kind: "none" }, null);
    expect(t.modal.querySelector(".raid-lock")).toBeNull();
  });

  it("says the due line", () => {
    expect(spottedLine({ kind: "due", raid: raid(), planner: false })).toBe("Here they come!");
  });
});

describe("raid result popup", () => {
  it("shows a good defence with its reward and no Repair now", () => {
    const { modal } = layers();
    raidResultPopup(result(true), { price: 50, blocked: null, buy: vi.fn() }, () => {}).mount(modal);
    const popup = modal.querySelector(".raid-result--good")!;
    expect(popup.textContent).toContain("Yard defended!");
    expect(popup.textContent).toContain("95%");
    expect(popup.querySelector(".raid-result__reward")!.textContent).toContain("+10");
    // A reward is a gain: green, said as gained (owner, 28 Oct).
    expect(popup.querySelector(".raid-result__reward .res-amount")!.getAttribute("data-change")).toBe("gain");
    expect(spokenText(popup.querySelector(".raid-result__reward")!)).toBe("Reward: Shiny 10 gained");
    expect(popup.querySelector(".raid-result__repair")).toBeNull();
  });

  it("shows a poor defence with what was taken, and buys Repair now", async () => {
    const { modal } = layers();
    const onClose = vi.fn();
    const buy = vi.fn(async () => null);
    raidResultPopup(result(false), { price: 50, blocked: null, buy }, onClose).mount(modal);
    const popup = modal.querySelector(".raid-result--poor")!;
    expect(popup.textContent).toContain("Damn those Wild Monsters!");
    expect(popup.querySelector(".raid-result__stolen")!.textContent).toContain("−1,200");
    // What the raiders took is a loss: red with a minus, said as lost (owner, 28 Oct).
    expect(spokenText(popup.querySelector(".raid-result__stolen .res-list")!)).toContain("Twigs 1,200 lost");
    // The repair price is a price, not a change: plain.
    expect(popup.querySelector(".raid-result__repair .res-amount")!.hasAttribute("data-change")).toBe(false);
    // Icons and numbers (batch 5): "[wrench] 2 repairing", "[lost] −1"; the sentences on hover and for a screen reader.
    expect(popup.querySelector<HTMLElement>(".raid-result__fact")!.title).toBe("2 damaged buildings are repairing now.");
    expect(popup.textContent).toContain("2 repairing");
    expect(popup.querySelector(".raid-result__fact--lost")!.getAttribute("aria-label")).toContain("1 housed monster was lost");

    buttonNamed(popup, "Repair now").click();
    await Promise.resolve();
    await Promise.resolve();
    expect(buy).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a Trojan Horse's own loss of resources even at a good defence (no Shiny, design §6)", () => {
    const { modal } = layers();
    const horse: RaidResult = {
      ...result(true),
      tribe: "wild",
      shiny: 0,
      stolen: { r1: 1_200, r2: 0, r3: 300, r4: 0 },
    };
    raidResultPopup(horse, { price: 50, blocked: null, buy: vi.fn() }, () => {}).mount(modal);
    const popup = modal.querySelector(".raid-result--good")!;
    expect(popup.querySelector(".raid-result__reward")).toBeNull();
    expect(popup.querySelector(".raid-result__stolen")!.textContent).toContain("1,200");
  });

  it("pictures the whole horse after a Trojan Horse fight, with its mouth, not its nodding-head strip (owner, 15 Nov)", () => {
    const { modal } = layers();
    raidResultPopup({ ...result(true), tribe: "wild", shiny: 0 }, null, () => {}).mount(modal);
    const src = modal.querySelector<HTMLImageElement>(".raid-result__splash")!.getAttribute("src")!;
    expect(src).toBe(horsePicture());
    expect(src).toMatch(/^\/assets\/buildings\/trojanhorse\/whole\.1\.png/);
    expect(src).not.toContain("anim");
  });

  it("ends the Christmas present's fight with the sender's letter, the result on it, one pop-up (beta 13)", () => {
    const { modal } = layers();
    raidResultPopup({ ...result(true), tribe: "gift", shiny: 0, from: "Abunakki" }, null, () => {}, "Bob").mount(modal);
    const popup = modal.querySelector(".trap-letter")!;
    expect(modal.querySelectorAll(".panel")).toHaveLength(1);
    expect(popup.querySelector(".panel__title")!.textContent).toBe("A Christmas Present");
    expect(popup.querySelector<HTMLImageElement>(".raid-result__splash")!.getAttribute("src")).toContain("C1-150.png");
    for (const words of ["Dear Bob,", "Noooo. Not our giant Pokey! We've worked on it all year long.", "Merry Christmas from the Abunakki tribe", "Yard defended!", "95%"])
      expect(popup.textContent).toContain(words);
    expect(popup.querySelector(".raid-result__reward")).toBeNull();
    expect(popup.querySelectorAll(".raid-result__actions button")).toHaveLength(1);
  });

  it("the horse's letter after a yard that did not hold: the loot, the repairs and Repair now", () => {
    const { modal } = layers();
    raidResultPopup({ ...result(false), tribe: "wild" }, { price: 50, blocked: null, buy: vi.fn() }, () => {}, "Bob").mount(modal);
    const popup = modal.querySelector(".trap-letter.raid-result--poor")!;
    for (const words of ["Never attack us again. We hope you learnt your lesson.", "The wild monsters", "Defence failed", "−1,200", "2 repairing", "Repair now"])
      expect(popup.textContent).toContain(words);
  });

  it("a tribe's raid keeps the plain result", () => {
    const { modal } = layers();
    raidResultPopup(result(true), null, () => {}, "Bob").mount(modal);
    expect(modal.querySelector(".trap-letter")).toBeNull();
    expect(modal.textContent).not.toContain("Dear");
  });

  it("pictures a tribe's raid with the tribe's own splash", () => {
    const { modal } = layers();
    raidResultPopup(result(true), null, () => {}).mount(modal);
    expect(modal.querySelector<HTMLImageElement>(".raid-result__splash")!.getAttribute("src")).toBe(
      "/assets/popups/tribe_kozu.v2.png",
    );
  });

  it("keeps the popup up with the reason when Repair now is refused", async () => {
    const { modal } = layers();
    raidResultPopup(result(false), { price: 50, blocked: null, buy: async () => "Not enough Shiny." }, () => {}).mount(
      modal,
    );
    buttonNamed(modal, "Repair now").click();
    await Promise.resolve();
    await Promise.resolve();
    const status = modal.querySelector<HTMLElement>(".raid-result__status")!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe("Not enough Shiny.");
  });
});

describe("raid frequency popup", () => {
  it("says ATTACK REPELLED after a good defence and saves the answer", () => {
    const { modal } = layers();
    const onAnswer = vi.fn();
    raidFrequencyPopup("Kozu", true, onAnswer).mount(modal);
    expect(modal.textContent).toContain("ATTACK REPELLED");
    expect(modal.querySelectorAll(".raid-frequency__choice")).toHaveLength(3);
    (modal.querySelector(".raid-frequency__choice--more") as HTMLButtonElement).click();
    expect(onAnswer).toHaveBeenCalledWith("more");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(modal.querySelector(".raid-frequency")).toBeNull();
  });

  it("uses a plain title after a poor defence, and closing keeps the last choice", () => {
    const { modal } = layers();
    const onAnswer = vi.fn();
    const popup = raidFrequencyPopup("Kozu", false, onAnswer).mount(modal);
    expect(modal.textContent).toContain("THE RAIDERS HAVE GONE");
    expect(modal.textContent).not.toContain("ATTACK REPELLED");
    popup.close();
    expect(onAnswer).toHaveBeenCalledWith(null);
  });
});

/** Frostmaw's frost raid (beta 10, owner 29 Nov 2026). */
describe("a frost raid's screens", () => {
  const ui = () => {
    const { modal, content } = layers();
    const actions = { onEngage: vi.fn(), onPrepare: vi.fn(), onMap: vi.fn(), notice: vi.fn() };
    return { modal, content, view: new RaidYardUi({ modal, content, ...actions }) };
  };
  const frost = (over: Partial<RaidView> = {}): RaidView =>
    raid({ tribe: "Frost", frost: true, monsters: { C6: 30, C12: 12, C11: 40, C8: 7 }, threat: 9, sides: 3, champion: { t: 6, l: 6 }, ...over });

  it("the mystery: ??? for the tribe, every name, every count and +N; silhouettes; threat, sides and time as ever", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: frost({ mystery: true }), secondsLeft: 265 }, null);
    const alert = t.modal.querySelector(".raid-alert")!;
    expect(alert.classList.contains("raid-alert--mystery")).toBe(true);
    expect(alert.querySelector(".raid-alert__tribe")!.textContent).toBe("??? Tribe");
    const cards = [...alert.querySelectorAll(".raid-alert__monster")];
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card.querySelector(".raid-alert__name")!.textContent).toBe("???");
      // The champion's level shows (owner, 30 Nov 2026); every monster's count stays hidden.
      const count = card.querySelector(".raid-alert__count")!.textContent;
      if (card.classList.contains("raid-alert__champion")) expect(count).toBe("Lv 6");
      else expect(count).toMatch(/\?\?\?$/);
      // A black silhouette of the real monster, cut from its transparent picture.
      expect(card.querySelector(".raid-alert__silhouette img")).not.toBeNull();
    }
    expect(alert.querySelector(".raid-alert__more")!.textContent).toBe("+??? more");
    expect(alert.querySelector(".raid-alert__shaman .raid-alert__eye")).not.toBeNull();
    // "i", not "?", beside the wall of "???" (neon r1).
    expect(alert.querySelector(".raid-alert__threat")!.textContent).toBe("Threat 9i");
    expect(alert.querySelector(".raid-alert__sides")!.textContent).toBe("3 sides");
    expect(alert.querySelector(".raid-alert__eta")!.textContent).toBe("4:25");
    // Nothing names Frostmaw, Krampus or a monster, in text or in a tooltip.
    const said = `${alert.textContent} ${[...alert.querySelectorAll("[title],[alt],[aria-label]")].map((one) => `${one.getAttribute("title")} ${one.getAttribute("alt")} ${one.getAttribute("aria-label")}`).join(" ")}`;
    for (const name of ["Frostmaw", "Krampus", "Ichi", "D.A.V.E.", "Fang", "Frost Tribe", "90 wild monsters"]) expect(said).not.toContain(name);
    // A frost raid moves no threat.
    expect(alert.querySelector(".raid-alert__hint")!.textContent).toBe("This raid won't change your Threat.");
    t.view.destroy();
  });

  it("met before: Frostmaw's tribe, Krampus and the monsters by name and count", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: frost(), secondsLeft: 200 }, null);
    const alert = t.modal.querySelector(".raid-alert")!;
    expect(alert.classList.contains("raid-alert--frost")).toBe(true);
    expect(alert.classList.contains("raid-alert--mystery")).toBe(false);
    expect(alert.querySelector(".raid-alert__tribe")!.textContent).toBe("Frostmaw Tribe");
    expect(alert.textContent).toContain("90 wild monsters");
    expect(alert.querySelector(".raid-alert__champion")!.textContent).toBe("ChampionKrampusLv 6");
    expect(alert.textContent).toContain("Project X");
    expect(alert.querySelector(".raid-alert__silhouette")).toBeNull();
    // The frost look of a monster that has one.
    const pictures = [...alert.querySelectorAll<HTMLImageElement>("img.raid-alert__portrait")].map((one) => one.src);
    expect(pictures.some((src) => src.includes("/portraits/frost/C6.webp"))).toBe(true);
    t.view.destroy();
  });

  it("the lock names the mystery as ???", () => {
    const t = ui();
    t.view.render({ kind: "locked", raid: frost({ phase: "fighting", mystery: true }) }, null);
    expect(t.modal.textContent).toContain("The ??? Tribe is raiding your yard!");
    t.view.destroy();
  });

  it("the reveal: the Frost Shaman, Frostmaw, a lore line, Krampus level 6, and on to the results", () => {
    const { modal } = layers();
    const closed = vi.fn();
    frostmawRevealPopup(closed).mount(modal);
    const reveal = modal.querySelector(".frostmaw-reveal")!;
    expect(reveal.querySelector(".frostmaw-reveal__name")!.textContent).toBe("Frostmaw");
    expect(reveal.querySelector<HTMLImageElement>(".frostmaw-reveal__picture")!.src).toContain("frostmaw-");
    expect(reveal.querySelector(".frostmaw-reveal__lore")!.textContent).toBe(
      "Old as the first snowfall, he sends his frozen tribe to any yard that burns too warm.",
    );
    expect(reveal.querySelector(".frostmaw-reveal__champion")!.textContent).toBe("ChampionKrampusLv 6");
    expect(reveal.querySelector(".frostmaw-reveal__kicker")!.textContent).toBe("The ??? Tribe's Frost Shaman");
    // One way on: no X beside "See battle results".
    expect(reveal.querySelector('button[aria-label^="Close"]')).toBeNull();
    buttonNamed(reveal, "See battle results").click();
    expect(closed).toHaveBeenCalled();
  });

  it("the result of a won frost raid names Frostmaw", () => {
    const { modal } = layers();
    raidResultPopup({ ...result(true), tribe: "Frost" }, null, () => undefined).mount(modal);
    expect(modal.textContent).toContain("You held off Frostmaw's frost raid!");
  });

  /** Everything a popup says, in text or in a picture's alt, title or aria-label. */
  const said = (root: Element): string =>
    `${root.textContent} ${[...root.querySelectorAll("[title],[alt],[aria-label]")].map((one) => `${one.getAttribute("title")} ${one.getAttribute("alt")} ${one.getAttribute("aria-label")}`).join(" ")}`;
  const frostResult = (defended: boolean, over: Partial<RaidResult> = {}): RaidResult => ({ ...result(defended), tribe: "Frost", ...over });

  it("the Christmas chain's steps 3 and 4: the result keeps the Frost Shaman's silhouette and never names Frostmaw (owner, 10 Dec 2026)", () => {
    for (const step of [3, 4]) {
      for (const defended of [true, false]) {
        const { modal } = layers();
        const popup = raidResultPopup(frostResult(defended, { chainStep: step }), { price: 50, blocked: null, buy: vi.fn() }, () => undefined).mount(modal);
        const card = modal.querySelector(".raid-result")!;
        expect(card.classList.contains("raid-result--mystery")).toBe(true);
        expect(card.querySelector(".raid-result__splash.raid-alert__shaman .raid-alert__eye")).not.toBeNull();
        expect([...card.querySelectorAll<HTMLImageElement>("img")].some((one) => one.src.includes("frostmaw-"))).toBe(false);
        expect(said(card)).not.toContain("Frostmaw");
        if (defended) expect(card.querySelector(".raid-result__lead")!.textContent).toBe("You held off the ??? Tribe's frost raid!");
        popup.close();
      }
    }
  });

  it("step 5 (the reveal) and frost raids after the chain: Frostmaw's painting and name", () => {
    for (const over of [{ chainStep: 5, reveal: true as const }, { chainStep: 5 }, { reveal: true as const }, {}]) {
      const { modal } = layers();
      const popup = raidResultPopup(frostResult(true, over), null, () => undefined).mount(modal);
      const card = modal.querySelector(".raid-result")!;
      expect(card.classList.contains("raid-result--mystery")).toBe(false);
      expect(card.querySelector(".raid-alert__shaman")).toBeNull();
      const splash = card.querySelector<HTMLImageElement>("img.raid-result__splash")!;
      expect(splash.src).toContain("frostmaw-");
      expect(splash.alt).toBe("Frostmaw");
      expect(card.querySelector(".raid-result__lead")!.textContent).toBe("You held off Frostmaw's frost raid!");
      popup.close();
    }
  });

  it("other raids' results are unchanged, a chain step or not", () => {
    const { modal } = layers();
    raidResultPopup({ ...result(true), chainStep: 3 }, null, () => undefined).mount(modal);
    const card = modal.querySelector(".raid-result")!;
    expect(card.classList.contains("raid-result--mystery")).toBe(false);
    expect(card.querySelector(".raid-alert__shaman")).toBeNull();
    expect(card.querySelector<HTMLImageElement>("img.raid-result__splash")!.alt).toBe("Kozu Tribe");
  });

  it("the frequency popup after steps 3 and 4 keeps the silhouette too; otherwise Frostmaw's painting", () => {
    const { modal } = layers();
    const hidden = raidFrequencyPopup("Frost", true, () => undefined, true).mount(modal);
    const asked = modal.querySelector(".raid-frequency")!;
    expect(asked.querySelector(".raid-result__splash.raid-alert__shaman")).not.toBeNull();
    expect(said(asked)).not.toContain("Frostmaw");
    hidden.close();
    raidFrequencyPopup("Frost", true, () => undefined).mount(modal);
    const named = modal.querySelector(".raid-frequency")!;
    expect(named.querySelector(".raid-alert__shaman")).toBeNull();
    expect(named.querySelector<HTMLImageElement>("img.raid-result__splash")!.alt).toBe("Frostmaw");
  });
});

describe("Moloch's raid on the Inferno yard (beta 11)", () => {
  const ui = () => {
    const { modal, content } = layers();
    const actions = { onEngage: vi.fn(), onPrepare: vi.fn(), onMap: vi.fn(), notice: vi.fn() };
    return { modal, content, view: new RaidYardUi({ modal, content, ...actions }) };
  };
  const inferno = (over: Partial<RaidView> = {}): RaidView =>
    raid({ tribe: "Inferno", inferno: true, monsters: { IC2: 60, IC6: 32, IC7: 22, IC5: 20 }, threat: 11, sides: 4, champion: { t: 4, l: 6 }, ...over });

  it("the alert: the Inferno title, Moloch's name and portrait, Inferno monsters, Korath, the Inferno's threat", () => {
    const t = ui();
    t.view.render({ kind: "alert", raid: inferno(), secondsLeft: 265 }, null);
    const alert = t.modal.querySelector(".raid-alert")!;
    expect(alert.classList.contains("raid-alert--inferno")).toBe(true);
    expect(t.modal.textContent).toContain("INFERNO MONSTER ALERT");
    expect(t.modal.textContent).not.toContain("WILD MONSTER ALERT");
    expect(alert.querySelector(".raid-alert__tribe")!.textContent).toBe("Moloch");
    expect(alert.querySelector(".raid-alert__lead")!.textContent).toBe("135 Inferno monsters are coming!");
    expect(alert.querySelector<HTMLImageElement>(".raid-alert__splash")!.src).toContain("portrait_moloch");
    expect(alert.querySelector(".raid-alert__champion")!.textContent).toBe("ChampionKorathLv 6");
    const threat = alert.querySelector(".raid-alert__threat")!;
    expect(threat.textContent).toContain("11");
    expect(threat.getAttribute("title")).toBe(THREAT_HINT);
    expect(alert.querySelector(".raid-alert__sides")!.textContent).toBe("4 sides");
    expect(alert.textContent).not.toContain("wild");
    t.view.destroy();
  });

  it("no threat pill at threat 0, nor on the pit raid (no threat)", () => {
    const { threat: _threat, ...bare } = inferno();
    for (const over of [{ threat: 0 }, { pit: true as const }]) {
      const t = ui();
      t.view.render({ kind: "alert", raid: { ...bare, ...over }, secondsLeft: 265 }, null);
      expect(t.modal.querySelector(".raid-alert__threat")).toBeNull();
      t.view.destroy();
    }
  });

  it("the top bar and the lock name Moloch and the Inferno yard", () => {
    const t = ui();
    t.view.render({ kind: "spotted", raid: inferno({ warned: 1 }), secondsLeft: 120 }, null);
    const bar = t.content.querySelector(".raid-bar")!;
    expect(bar.classList.contains("raid-bar--inferno")).toBe(true);
    expect(bar.querySelector(".raid-bar__title")!.textContent).toBe("MOLOCH'S ARMY SPOTTED!");
    t.view.render({ kind: "locked", raid: inferno({ phase: "fighting" }) }, null);
    expect(t.modal.querySelector(".raid-lock--inferno .yard-attack-lock__title")!.textContent).toBe(
      "Moloch is raiding your Inferno yard!",
    );
    t.view.destroy();
  });

  it("the result: Moloch's words, the Inferno's resources", () => {
    const won = raidResultPopup({ ...result(true), tribe: "Inferno", inferno: true }, null, () => undefined);
    expect(won.element.classList.contains("raid-result--inferno")).toBe(true);
    expect(won.element.textContent).toContain("You held off Moloch's raid!");
    expect(won.element.textContent).toContain("+10");
    const lost = raidResultPopup({ ...result(false), tribe: "Inferno", inferno: true }, null, () => undefined);
    expect(lost.element.textContent).toContain("Moloch broke through!");
    expect(lost.element.textContent).toContain("Moloch took");
    expect(lost.element.textContent).not.toContain("Wild Monsters");
    const said = spokenText(lost.element.querySelector(".raid-result__stolen")!);
    expect(said).toContain("Bone");
    expect(said).toContain("Sulfur");
  });

  it("the frequency pop-up: Moloch's taunt, and the surface's choices, which size his raids too", () => {
    const popup = raidFrequencyPopup("Inferno", true, () => undefined);
    expect(popup.element.textContent).toContain("I'm simply testing your defences.");
    expect(popup.element.textContent).toContain("How often should raids come back?");
    expect(popup.element.textContent).toContain("Bigger raids, every 2 days");
    expect(popup.element.textContent).toContain("Bring more monsters next time.");
  });
});
