// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompletedJob } from "@/api/types";
import { typeName } from "@/game/yard/planner/summary";
import { spokenText } from "@/ui/resourceIcon";
import { awayNoticeText, groupCompletedJobs, jobLine, jobLineText, noticeText } from "./JobNotices";

/**
 * The yard's job lines (design §3.1 "Notices"), as the bell's list shows
 * them (#257): one per kind, grouped, each building a button.
 */

const CANNON = 20;
const SNIPER = 21;
const SILO = 6;

/** The starter base the catch-up put in an empty main yard (issue #154). */
const starter = (resources = { r1: 1600, r2: 1600, r3: 0, r4: 0 }): CompletedJob => ({
  kind: "starterBase",
  id: 1,
  t: 14,
  at: 100,
  detail: {
    buildings: [
      { id: 1, t: 14, x: -70, y: 0, level: 1 },
      { id: 2, t: 1, x: 60, y: 0, level: 1 },
      { id: 3, t: 2, x: 60, y: 70, level: 1 },
      { id: 4, t: 12, x: 60, y: -70, level: 1 },
    ],
    resources,
  },
});

const READY = "Your yard is ready: a Town Hall and three starter buildings were placed";
const READY_WITH_GRANT = `${READY}. You also got 1,600 Twigs and 1,600 Pebbles`;

const upgrade = (id: number, t: number, level: number, at = 100): CompletedJob => ({
  kind: "upgrade",
  id,
  t,
  at,
  detail: { from: level - 1, level, points: 10 },
});

describe("groupCompletedJobs", () => {
  it("says a Radio Tower the server took down, and what came back (D15)", () => {
    const radio: CompletedJob = {
      kind: "radioRemoved",
      id: 9,
      t: 113,
      at: 100,
      detail: { refund: { r1: 2000, r2: 2000, r3: 500, r4: 0 } },
    };
    const groups = groupCompletedJobs([radio]);
    expect(noticeText(groups[0]!)).toBe(
      "The Radio Tower is gone: 2,000 Twigs, 2,000 Pebbles, 500 Putty refunded",
    );
    expect(groups[0]!.items[0]!.buildingId).toBeNull();
    expect(awayNoticeText(groups)).toBe(
      "While you were away: the Radio Tower is gone: 2,000 Twigs, 2,000 Pebbles, 500 Putty refunded",
    );
    expect(
      noticeText(groupCompletedJobs([{ ...radio, detail: { refund: { r1: 0, r2: 0, r3: 0, r4: 0 } } }])[0]!),
    ).toBe("The Radio Tower is gone: nothing refunded (your storage is full)");
  });

  it("says a Map Room the server added to a Map Room 2 yard that had none (owner 2026-09-28)", () => {
    const added: CompletedJob = {
      kind: "mapRoomAdded",
      id: 601,
      t: 11,
      at: 100,
      detail: { level: 2, x: -90, y: -50 },
    };
    const groups = groupCompletedJobs([added]);
    expect(noticeText(groups[0]!)).toBe("A Map Room was added to your yard");
    expect(groups[0]!.items[0]!.buildingId).toBe(601);
    expect(awayNoticeText(groups)).toBe("While you were away: a Map Room was added to your yard");
    expect(awayNoticeText(groupCompletedJobs([upgrade(1, CANNON, 5), added]))).toBe(
      `While you were away: upgrade finished: ${typeName(CANNON)} 5; a Map Room was added to your yard`,
    );
  });

  it("says the starter base as a sentence of its own, ahead of the away lead-in (#154)", () => {
    const added: CompletedJob = {
      kind: "mapRoomAdded",
      id: 5,
      t: 11,
      at: 100,
      detail: { level: 2, x: 0, y: 150 },
    };
    const groups = groupCompletedJobs([starter(), added]);
    expect(groups.map((group) => group.kind)).toEqual(["starterBase", "mapRoomAdded"]);
    expect(noticeText(groups[0]!)).toBe(READY_WITH_GRANT);
    expect(groups[0]!.items[0]!.buildingId).toBe(1);
    // A line of several sentences ends with a full stop; a line of one reads as a list row.
    expect(awayNoticeText(groupCompletedJobs([starter()]))).toBe(`${READY_WITH_GRANT}.`);
    expect(awayNoticeText(groups)).toBe(
      `${READY_WITH_GRANT}. While you were away: a Map Room was added to your yard.`,
    );
  });

  it("leaves the resources out of the starter sentence when the storage took none", () => {
    const [group] = groupCompletedJobs([starter({ r1: 0, r2: 0, r3: 0, r4: 0 })]);
    expect(noticeText(group!)).toBe(READY);
    const [partial] = groupCompletedJobs([starter({ r1: 500, r2: 0, r3: 0, r4: 0 })]);
    expect(noticeText(partial!)).toBe(`${READY}. You also got 500 Twigs`);
  });

  it("groups the upgrades that land together into one line, in the order they finished", () => {
    const groups = groupCompletedJobs([upgrade(1, CANNON, 5), upgrade(2, SNIPER, 3), upgrade(3, SILO, 7)]);
    expect(groups).toHaveLength(1);
    expect(noticeText(groups[0]!)).toBe(
      `3 upgrades finished: ${typeName(CANNON)} 5, ${typeName(SNIPER)} 3, ${typeName(SILO)} 7`,
    );
    expect(groups[0]!.items.map((item) => item.buildingId)).toEqual([1, 2, 3]);
  });

  it("says a single job in the singular", () => {
    const [group] = groupCompletedJobs([upgrade(4, CANNON, 2)]);
    expect(noticeText(group!)).toBe(`Upgrade finished: ${typeName(CANNON)} 2`);
  });

  it("keeps each kind apart: builds without a level 1, fortifications, and store buffs running out", () => {
    const groups = groupCompletedJobs([
      { kind: "build", id: 7, t: SILO, at: 1, detail: { from: 0, level: 1, points: 5 } },
      upgrade(8, CANNON, 6),
      { kind: "build", id: 9, t: CANNON, at: 2, detail: { from: 0, level: 3, points: 5 } },
      { kind: "fortify", id: 10, t: SNIPER, at: 3, detail: { from: 4, level: 4, fort: 2, points: 0 } },
      { kind: "storeItem", id: "BST", t: null, at: 4, detail: {} },
    ]);
    expect(groups.map(noticeText)).toEqual([
      `2 builds finished: ${typeName(SILO)}, ${typeName(CANNON)} 3`,
      `Upgrade finished: ${typeName(CANNON)} 6`,
      `Fortification finished: ${typeName(SNIPER)} (fortification 2)`,
      "Ran out: Sharper Tools",
    ]);
    expect(groups[3]!.items[0]!.buildingId).toBeNull();
  });

  it("names an Inferno yard's finished fortify as a Brimstone rune (beta 12)", () => {
    const groups = groupCompletedJobs([
      { kind: "fortify", id: 10, t: SNIPER, at: 3, detail: { from: 6, level: 6, fort: 2, rune: 2, points: 0 } },
      { kind: "fortify", id: 11, t: SNIPER, at: 4, detail: { from: 6, level: 6, fort: 3, rune: 3, points: 0 } },
      { kind: "fortify", id: 12, t: SNIPER, at: 5, detail: { from: 4, level: 4, fort: 1, points: 0 } },
    ]);
    expect(groups.map(noticeText)).toEqual([
      `2 Brimstone runes finished: ${typeName(SNIPER)} (rune 2), ${typeName(SNIPER)} (rune 3)`,
      `Fortification finished: ${typeName(SNIPER)} (fortification 1)`,
    ]);
  });

  it("names an unlocked monster (#104)", () => {
    const [group] = groupCompletedJobs([{ kind: "unlock", id: "C5", t: null, at: 1, detail: {} }]);
    expect(noticeText(group!)).toBe("Unlock finished: Eye-ra");
    expect(group!.items[0]!.buildingId).toBeNull();
  });

  it("names a trained monster with its new level, pointing at its academy (#116)", () => {
    const groups = groupCompletedJobs([
      { kind: "train", id: "C2", t: null, at: 1, detail: { level: 4, academy: 12 } },
      { kind: "train", id: "C5", t: null, at: 2, detail: { level: 2, academy: null } },
    ]);
    expect(noticeText(groups[0]!)).toBe("2 trainings finished: Octo-ooze 4, Eye-ra 2");
    expect(groups[0]!.items.map((item) => item.buildingId)).toEqual([12, null]);
  });

  it("names a researched ability with its rank, pointing at the Lab (#118)", () => {
    const [group] = groupCompletedJobs([
      { kind: "research", id: "C3", t: null, at: 1, detail: { rank: 2, lab: 9 } },
    ]);
    expect(noticeText(group!)).toBe("Research finished: Bolt: Teleportation 2");
    expect(group!.items[0]!.buildingId).toBe(9);
  });

  it("says a champion starved and what it lost (#123)", () => {
    const [one] = groupCompletedJobs([
      { kind: "starve", id: "G2", t: null, at: 1, detail: { level: 3, feeds: 1, foodBonus: 0 } },
    ]);
    expect(noticeText(one!)).toBe("Your champion starved: Drull lost a feed");
    const [two] = groupCompletedJobs([
      { kind: "starve", id: "G1", t: null, at: 1, detail: { level: 6, feeds: 0, foodBonus: 2 } },
      { kind: "starve", id: "G1", t: null, at: 2, detail: { level: 6, feeds: 0, foodBonus: 1 } },
    ]);
    expect(noticeText(two!)).toBe("Your champion starved 2 times: Gorgo lost a food bonus, Gorgo lost a food bonus");
  });

  it("says a champion's egg hatched, as a sentence of its own", () => {
    const hatch: CompletedJob = { kind: "championHatch", id: "G2", t: null, at: 1, detail: {} };
    const [group] = groupCompletedJobs([hatch]);
    expect(noticeText(group!)).toBe("Your Drull has hatched!");
    expect(jobLineText("jobs", [hatch])).toBe("Your Drull has hatched!");
    expect(jobLineText("away", [hatch, upgrade(1, CANNON, 5)])).toBe(
      `Your Drull has hatched! While you were away: upgrade finished: ${typeName(CANNON)} 5.`,
    );
    expect(jobLine("away", [hatch, upgrade(1, CANNON, 5)], null).textContent).toBe(
      `Your Drull has hatched! While you were away: upgrade finished: ${typeName(CANNON)} 5.`,
    );
  });

  it("reads a kind a later phase adds through its common keys", () => {
    const [group] = groupCompletedJobs([{ kind: "hunger", id: "C5", t: null, at: 1, detail: {} }]);
    expect(noticeText(group!)).toBe("Hunger finished: C5");
  });

  it("names the monsters lost when housing shrank", () => {
    const cull = (id: string, count: number) => ({ kind: "cull", id, t: null, at: 1, detail: { count } });
    const [group] = groupCompletedJobs([cull("C1", 2), cull("C5", 1)]);
    expect(noticeText(group!)).toBe("Not enough housing: 3 monsters left your yard (2 Pokey, 1 Eye-ra)");
    const [one] = groupCompletedJobs([cull("C1", 1)]);
    expect(noticeText(one!)).toBe("Not enough housing: 1 monster left your yard (1 Pokey)");
    expect(jobLineText("away", [cull("C1", 2), cull("C5", 1)])).toBe(
      "While you were away: not enough housing: 3 monsters left your yard (2 Pokey, 1 Eye-ra)",
    );
  });

  it("counts hatched monsters, not their types, by name (#142)", () => {
    const hatch = (id: string, count: number) => ({ kind: "hatch", id, t: null, at: 1, detail: { count } });
    const [group] = groupCompletedJobs([hatch("C1", 10), hatch("C5", 2)]);
    expect(noticeText(group!)).toBe("12 monsters hatched: 10 Pokey, 2 Eye-ra");
    const [one] = groupCompletedJobs([hatch("C1", 1)]);
    expect(noticeText(one!)).toBe("A monster hatched: Pokey");
  });

  it("makes nothing of nothing", () => {
    expect(groupCompletedJobs([])).toEqual([]);
  });
});

describe("awayNoticeText", () => {
  it("heads the jobs the load finished with 'While you were away' (#135)", () => {
    expect(awayNoticeText(groupCompletedJobs([upgrade(1, CANNON, 5), upgrade(2, SILO, 7)]))).toBe(
      `While you were away: 2 upgrades finished: ${typeName(CANNON)} 5, ${typeName(SILO)} 7`,
    );
  });

  it("puts every kind in the one line, each heading carried on mid-sentence", () => {
    const groups = groupCompletedJobs([
      upgrade(1, CANNON, 5),
      { kind: "storeItem", id: "BST", t: null, at: 200, detail: {} },
    ]);
    expect(awayNoticeText(groups)).toBe(
      `While you were away: upgrade finished: ${typeName(CANNON)} 5; ran out: Sharper Tools`,
    );
  });

  it("is empty when nothing finished", () => {
    expect(awayNoticeText([])).toBe("");
  });
});

describe("outpost notices (#187)", () => {
  const attacked: CompletedJob = {
    kind: "outpostAttacked",
    id: "22913802243206",
    t: null,
    at: 50,
    detail: {
      text: "Bramble attacked your outpost at (243, 206). It was left 63% damaged, and 1,234 Twigs were looted.",
      x: 243,
      y: 206,
    },
  };
  const taken: CompletedJob = {
    kind: "outpostTaken",
    id: "22913802243206",
    t: null,
    at: 60,
    detail: {
      text: "Bramble took your outpost at (243, 206). It is theirs now, with every building on it.",
      x: 243,
      y: 206,
    },
  };

  it("tells each as a sentence of its own, ahead of what finished", () => {
    expect(awayNoticeText(groupCompletedJobs([upgrade(1, CANNON, 5), attacked, taken]))).toBe(
      "Bramble attacked your outpost at (243, 206). It was left 63% damaged, and 1,234 Twigs were looted. " +
        "Bramble took your outpost at (243, 206). It is theirs now, with every building on it. " +
        `While you were away: upgrade finished: ${typeName(CANNON)} 5.`,
    );
  });

  it("stands alone when nothing else happened, its full stop kept", () => {
    expect(awayNoticeText(groupCompletedJobs([attacked]))).toBe(
      "Bramble attacked your outpost at (243, 206). It was left 63% damaged, and 1,234 Twigs were looted.",
    );
  });

  it("says which happened when the server sent no text", () => {
    const bare = (job: CompletedJob): CompletedJob => ({ ...job, detail: { x: 243, y: 206 } });
    expect(awayNoticeText(groupCompletedJobs([bare(attacked)]))).toBe("One of your outposts was attacked");
    expect(awayNoticeText(groupCompletedJobs([bare(taken)]))).toBe("One of your outposts was taken");
  });
});

describe("yard defence notices (#242)", () => {
  const defended = (text?: string): CompletedJob => ({
    kind: "yardAttacked",
    id: "1234",
    t: null,
    at: 70,
    detail: text === undefined ? { x: null, y: null } : { text, x: null, y: null },
  });

  it("tells it as a sentence of its own, ahead of what finished", () => {
    expect(
      awayNoticeText(
        groupCompletedJobs([
          upgrade(1, CANNON, 5),
          defended("Kai_Builds attacked your yard. It was left 40% damaged, and 500 Goo were looted."),
        ]),
      ),
    ).toBe(
      "Kai_Builds attacked your yard. It was left 40% damaged, and 500 Goo were looted. " +
        `While you were away: upgrade finished: ${typeName(CANNON)} 5.`,
    );
  });

  it("says the yard was attacked when the server sent no text", () => {
    expect(awayNoticeText(groupCompletedJobs([defended()]))).toBe("Your yard was attacked");
  });

  it("an attack on the Inferno yard is told the same way (Inferno WP 3.4)", () => {
    const inferno = (text?: string): CompletedJob => ({ ...defended(text), kind: "infernoAttacked" });
    const text = "Bramble attacked your Inferno yard. It was left 30% damaged, and 1,200 Bone were looted.";
    expect(awayNoticeText(groupCompletedJobs([inferno(text)]))).toBe(text);
    // Two attacks in one row: each sentence ends with its full stop, the last one too (S3 browser check).
    expect(jobLine("away", [inferno(text), inferno(text)], null).textContent).toBe(`${text} ${text}`);
    expect(awayNoticeText(groupCompletedJobs([inferno()]))).toBe("Your Inferno yard was attacked");
  });

  it("is never counted as a finished job", () => {
    expect(groupCompletedJobs([defended("X attacked your yard.")])).toEqual([
      { kind: "yardAttacked", heading: "X attacked your yard", items: [], tail: "", standalone: true },
    ]);
  });
});

describe("attack notices with their numbers (less-text job 3)", () => {
  const SENTENCE = "Bramble attacked your yard. It was left 63% damaged. 1,234 Twigs and 500 Goo were looted.";
  const numbered = (kind = "yardAttacked", subject = "Bramble attacked your yard"): CompletedJob => ({
    kind,
    id: "1234",
    t: null,
    at: 70,
    detail: {
      text: SENTENCE,
      x: null,
      y: null,
      subject,
      stats: { damage: 63, loot: { r1: 1234, r4: 500 }, housedLost: 7 },
    },
  });

  it("shows who attacked, then the damage and loot as icons, first in the line", () => {
    const line = jobLine("away", [upgrade(1, CANNON, 5), numbered()], null);
    const [block, rest] = [...line.children] as HTMLElement[];
    expect(block!.className).toBe("attack-notice");
    expect(block!.querySelector(".attack-notice__subject")!.textContent).toBe("Bramble attacked your yard");
    expect(block!.querySelector('[data-icon="yarddamage2"]')).not.toBeNull();
    // The words are on the icons: the wall, then each pile.
    expect(spokenText(block!.querySelector(".attack-stats")!)).toBe("Yard damage 63% Twigs 1,234 lost Goo 500 lost");
    // The loot was taken from this player: red with a minus (owner, 28 Oct); the damage stays plain.
    const twigs = block!.querySelector<HTMLElement>('.res-amount[data-resource="r1"]')!;
    expect(twigs.dataset["change"]).toBe("loss");
    expect(twigs.querySelector(".res-amount__value")?.textContent).toBe("−1,234");
    expect(block!.querySelector(".icon-amount")?.hasAttribute("data-change")).toBe(false);
    // The housed monsters lost are not told (owner, 27 Oct).
    expect(block!.textContent).not.toContain("7");
    expect(rest!.textContent).toBe(`While you were away: upgrade finished: ${typeName(CANNON)} 5`);
  });

  it("keeps the whole sentence as the plain text the row's tooltip uses", () => {
    expect(jobLineText("away", [numbered()])).toBe(SENTENCE);
  });

  it("an Inferno yard's loot shows the Inferno's piles", () => {
    const line = jobLine("away", [numbered("infernoAttacked", "Bramble attacked your Inferno yard")], null);
    expect(spokenText(line.querySelector(".attack-stats")!)).toBe("Yard damage 63% Bone 1,234 lost Magma 500 lost");
    expect(line.querySelector(".attack-notice__rest")).toBeNull();
  });

  it("an older notice, with no numbers, keeps its sentence", () => {
    const job = numbered();
    const old = { ...job, detail: { text: SENTENCE, x: null, y: null } } as CompletedJob;
    const line = jobLine("away", [old], null);
    expect(line.querySelector(".attack-notice")).toBeNull();
    expect(line.textContent).toBe(SENTENCE);
  });

  it("nothing taken is the damage alone", () => {
    const job = numbered();
    const line = jobLine("away", [{ ...job, detail: { ...job.detail, stats: { damage: 12, loot: {} } } }], null);
    expect(spokenText(line.querySelector(".attack-stats")!)).toBe("Yard damage 12%");
  });
});

describe("jobLine", () => {
  let select: ReturnType<typeof vi.fn<(id: number) => void>>;

  beforeEach(() => {
    select = vi.fn<(id: number) => void>();
  });

  const buttons = (line: HTMLElement): HTMLButtonElement[] => [
    ...line.querySelectorAll<HTMLButtonElement>(".job-notice__building"),
  ];

  it("words one kind of job, each building a button that selects it", () => {
    const line = jobLine("jobs", [upgrade(1, CANNON, 5), upgrade(2, SNIPER, 3)], select);
    expect(line.textContent).toBe(`2 upgrades finished: ${typeName(CANNON)} 5, ${typeName(SNIPER)} 3`);
    expect(buttons(line).map((one) => one.textContent)).toEqual([`${typeName(CANNON)} 5`, `${typeName(SNIPER)} 3`]);
    buttons(line)[1]!.click();
    expect(select).toHaveBeenCalledWith(2);
  });

  it("says a building in another yard as plain text", () => {
    const line = jobLine("jobs", [upgrade(1, CANNON, 5)], null);
    expect(line.textContent).toBe(`Upgrade finished: ${typeName(CANNON)} 5`);
    expect(buttons(line)).toEqual([]);
  });

  it("says what finished while the player was away as one line, hatches in it, buildings still buttons", () => {
    const hatch = { kind: "hatch", id: "C1", t: null, at: 1, detail: { count: 1 } };
    const completed: CompletedJob[] = [
      upgrade(1, CANNON, 5),
      { kind: "build", id: 2, t: SILO, at: 150, detail: { from: 0, level: 1, points: 5 } },
      hatch,
    ];
    const line = jobLine("away", completed, select);
    const text =
      `While you were away: upgrade finished: ${typeName(CANNON)} 5; build finished: ${typeName(SILO)}; ` +
      "a monster hatched: Pokey";
    expect(line.textContent).toBe(text);
    expect(jobLineText("away", completed)).toBe(text);
    expect(buttons(line)).toHaveLength(2);
    buttons(line)[1]!.click();
    expect(select).toHaveBeenCalledWith(2);
  });

  it("says the added Map Room in the away line, the Map Room a button that selects it", () => {
    const line = jobLine("away", [{ kind: "mapRoomAdded", id: 601, t: 11, at: 100, detail: { level: 2, x: -90, y: -50 } }], select);
    expect(line.textContent).toBe("While you were away: a Map Room was added to your yard");
    buttons(line)[0]!.click();
    expect(select).toHaveBeenCalledWith(601);
  });

  it("puts the starter base first in the away line, its Town Hall a button that selects it", () => {
    const line = jobLine("away", [upgrade(7, CANNON, 2), starter()], select);
    expect(line.textContent).toBe(`${READY_WITH_GRANT}. While you were away: upgrade finished: ${typeName(CANNON)} 2.`);
    expect(buttons(line).map((one) => one.textContent)).toEqual(["Town Hall", `${typeName(CANNON)} 2`]);
    buttons(line)[0]!.click();
    expect(select).toHaveBeenCalledWith(1);
  });

  it("is empty for nothing", () => {
    expect(jobLine("away", [], select).textContent).toBe("");
    expect(jobLineText("jobs", [])).toBe("");
  });
});
