// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { CheatBug, CheatCounts, CheatEntry, CheatPlayer, CheatYard } from "./api";
import { FlaggedSection, bugWords, fieldWord, recentFlagged, shownPlayers, triesOf, tryQuiet, yardName } from "./flagged";

/**
 * The Flagged list: one row per player, newest first, with refused fight and
 * economy saves as counted chips, what did not match in plain words, the
 * yards by their owner's name (bots marked), and every entry loaded when a
 * row opens. Read-only: it only ever sends GETs.
 *
 * Tidied (owner, 17 Dec 2026): a player with only tucked-away entries (after
 * an update, siege only, a known bug since fixed) waits behind "Show all",
 * retries fold into one try, and the figures, the tab's badge and Home count
 * real tries once.
 */

interface Call {
  method: string;
  path: string;
}

let calls: Call[] = [];
let answers: Record<string, [number, unknown]> = {};

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const counts = (over: Partial<CheatCounts> = {}): CheatCounts => ({
  fight: { refused: 0, flagged: 0 },
  economy: { refused: 0, flagged: 0 },
  attack: 0,
  yardSave: 0,
  loot: 0,
  other: 0,
  ...over,
});

const BLUETENIT_FIELDS = [
  { name: "buildinghealthdata", count: 3 },
  { name: "attackloot", count: 2 },
  { name: "damage", count: 2 },
  { name: "attackerchampion", count: 1 },
];

const bluetenit = (over: Partial<CheatPlayer> = {}): CheatPlayer => ({
  userid: 552,
  username: "Bluetenit",
  banned: false,
  gone: false,
  violations: 3,
  attackViolations: 0,
  counts: counts({ fight: { refused: 3, flagged: 0 } }),
  fields: BLUETENIT_FIELDS,
  yards: [
    { key: "save:1200", kind: "yard", baseid: "1200", type: "main", owner: { userid: 2199, username: "yardlord", bot: true }, count: 1 },
    { key: "descent:202", kind: "descent", baseid: "202", type: null, owner: null, count: 1 },
    { key: "base:999", kind: "unknown", baseid: "999", type: null, owner: null, count: 1 },
  ],
  first: ago(600),
  last: ago(5),
  entries: 3,
  banReason: null,
  tidy: {
    real: 3,
    realCounts: counts({ fight: { refused: 3, flagged: 0 } }),
    realFields: BLUETENIT_FIELDS,
    lastReal: ago(5),
    afterUpdate: 0,
    siegeOnly: 0,
    knownBugs: [],
    folded: 0,
  },
  ...over,
});

const SAVER_COUNTS = counts({ economy: { refused: 1, flagged: 2 }, attack: 1 });
const saver: CheatPlayer = bluetenit({
  userid: 77,
  username: "Saver",
  counts: SAVER_COUNTS,
  fields: [{ name: "overCap", count: 3 }],
  yards: [{ key: "own:1300", kind: "yard", baseid: "1300", type: "main", owner: { userid: 77, username: "Saver", bot: false }, count: 3 }],
  banned: true,
  last: ago(90),
  tidy: {
    real: 4,
    realCounts: SAVER_COUNTS,
    realFields: [{ name: "overCap", count: 3 }],
    lastReal: ago(90),
    afterUpdate: 0,
    siegeOnly: 0,
    knownBugs: [],
    folded: 0,
  },
});

/** A player whose every entry is tucked away: 2 after an update (3 entries, a retry folded), 1 siege only. */
const stale: CheatPlayer = bluetenit({
  userid: 31,
  username: "Stale",
  counts: counts({ fight: { refused: 3, flagged: 1 } }),
  fields: [{ name: "attackloot", count: 3 }, { name: "attackersiege", count: 1 }],
  last: ago(2),
  entries: 4,
  tidy: { real: 0, realCounts: counts(), realFields: [], lastReal: null, afterUpdate: 2, siegeOnly: 1, knownBugs: [], folded: 1 },
});

/** The Wasteland Flinger bug, fixed in 11.9, as the server names it. */
const FLING_BUG: CheatBug = {
  id: "wasteland-fling",
  label: "Flinger room in the Wasteland",
  fixedIn: "11.9",
  why: "Wasteland attacks filled the Flinger to 2,250 whatever its level, and the server refused the fuller fling. Fixed in 11.9",
};

/** A player whose only entries came from a known bug: 2 tries, refused, this week. */
const flung: CheatPlayer = bluetenit({
  userid: 44,
  username: "Flung",
  counts: counts({ fight: { refused: 2, flagged: 0 } }),
  fields: [{ name: "flingOverRoom", count: 2 }],
  last: ago(30),
  entries: 2,
  tidy: { real: 0, realCounts: counts(), realFields: [], lastReal: null, afterUpdate: 0, siegeOnly: 0, knownBugs: [{ ...FLING_BUG, count: 2 }], folded: 0 },
});

const entry = (over: Partial<CheatEntry> = {}): CheatEntry => ({
  time: ago(5),
  kind: "fight",
  outcome: "refused",
  fields: ["damage", "buildinghealthdata", "attackloot"],
  baseid: "1200",
  message: "Attack save on base 1200 rejected (reject): disagrees with the replay on damage, buildinghealthdata, attackloot [save 1200]",
  yard: { key: "save:1200", kind: "yard", baseid: "1200", type: "main", owner: { userid: 2199, username: "yardlord", bot: true } },
  afterUpdate: false,
  bug: null,
  quiet: null,
  try: 0,
  ...over,
});

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  calls = [];
  answers = {
    "GET /admin/flagged": [200, { error: 0, players: [bluetenit(), saver] }],
    "GET /admin/flagged/552": [
      200,
      {
        error: 0,
        player: bluetenit(),
        history: [
          entry(),
          entry({
            time: ago(400),
            outcome: "flagged",
            fields: ["attackerchampion"],
            baseid: "999",
            yard: { key: "base:999", kind: "unknown", baseid: "999", type: null, owner: null },
            message: "Attack save on base 999 flagged (log): disagrees with the replay on attackerchampion",
            try: 1,
          }),
        ],
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const parsed = new URL(url, "http://localhost");
      const method = init.method ?? "GET";
      calls.push({ method, path: parsed.pathname });
      const key = Object.keys(answers)
        .filter((k) => {
          const [m, end] = k.split(" ");
          return m === method && parsed.pathname.endsWith(end!);
        })
        .sort((a, b) => b.length - a.length)[0];
      if (key === undefined) return new Response("Not Found", { status: 404 });
      const [status, body] = answers[key]!;
      return Response.json(body, { status });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const mount = async () => {
  const opened: number[] = [];
  const attackLogs: number[] = [];
  const view = new FlaggedSection({
    say: () => undefined,
    openPlayer: (userid) => opened.push(userid),
    openAttacks: (userid) => attackLogs.push(userid),
  });
  document.body.append(view.element);
  await view.refresh();
  await settle();
  return { view, opened, attackLogs };
};

describe("fieldWord and yardName", () => {
  it("puts the fight's fields in plain words and splits an economy rule", () => {
    expect(fieldWord("buildinghealthdata")).toBe("Building health");
    expect(fieldWord("attackloot")).toBe("Loot");
    expect(fieldWord("attackerchampion")).toBe("Champion HP");
    expect(fieldWord("overCap")).toBe("Over cap");
    expect(fieldWord("basevalueMismatch")).toBe("Basevalue mismatch");
  });

  it("names a yard by its owner, or by its base id when it is gone", () => {
    const owner = { userid: 2199, username: "yardlord", bot: true };
    expect(yardName({ key: "save:1200", kind: "yard", baseid: "1200", type: "main", owner })).toBe("yardlord");
    expect(yardName({ key: "own:999", kind: "yard", baseid: "999", type: null, owner: null })).toBe("base 999");
    expect(yardName({ key: "save:5", kind: "yard", baseid: "", type: null, owner: null })).toBe("a yard now gone");
  });

  it("names a yard with no row by what it is, and an old untagged base plainly (Bluetenit's 201, 202, 207)", () => {
    const rowless = (kind: CheatYard["kind"], baseid: string): CheatYard => ({ key: `${kind}:${baseid}`, kind, baseid, type: null, owner: null });
    expect(yardName(rowless("descent", "201"))).toBe("Descent yard 1");
    expect(yardName(rowless("descent", "207"))).toBe("Descent yard 7");
    expect(yardName(rowless("inferno-tribe", "300"))).toBe("Moloch tribe (base 300)");
    expect(yardName(rowless("mr1-tribe", "5"))).toBe("Map Room 1 tribe (base 5)");
    expect(["201", "202", "207"].map((baseid) => yardName(rowless("unknown", baseid)))).toEqual(["base 201", "base 202", "base 207"]);
    expect(yardName(rowless("wasteland", "301"))).toBe("Wasteland (base 301)");
  });

  it("names the resources a save claimed too much of", () => {
    expect(["r1", "r2", "r3", "r4"].map(fieldWord)).toEqual(["Twigs", "Pebbles", "Putty", "Goo"]);
  });
});

describe("tidying helpers", () => {
  it("shows the players with a real try, newest real try first; Show all brings back everyone in the server's order", () => {
    const older = bluetenit({ userid: 1, tidy: { ...bluetenit().tidy, lastReal: ago(900) } });
    expect(shownPlayers([stale, older, saver, bluetenit()], false).map((p) => p.userid)).toEqual([552, 77, 1]);
    expect(shownPlayers([stale, older, saver, bluetenit()], true).map((p) => p.userid)).toEqual([31, 1, 77, 552]);
  });

  it("counts players with a real try this week, each once (the tab's badge and Home)", () => {
    const lastWeek = bluetenit({ userid: 2, tidy: { ...bluetenit().tidy, lastReal: ago(8 * 24 * 60) } });
    expect(recentFlagged([bluetenit(), saver, stale, lastWeek], NOW)).toBe(2);
  });

  it("groups an opened player's entries into tries, real tries apart from tucked-away ones", () => {
    const history = [
      entry({ try: 0 }),
      entry({ try: 0, time: ago(8) }),
      entry({ try: 1, afterUpdate: true, quiet: "update" }),
      entry({ try: 2, quiet: "siege", fields: ["attackersiege"] }),
      entry({ try: 3, time: ago(500) }),
    ];
    const { real, quiet } = triesOf(history);
    expect(real.map((group) => group.length)).toEqual([2, 1]);
    expect(quiet.map((group) => group[0]!.quiet)).toEqual(["update", "siege"]);
  });

  it("names a try's reason as the server does: the siege, else a known bug, else an update", () => {
    const bugged = entry({ quiet: "bug", bug: FLING_BUG, afterUpdate: true });
    expect(tryQuiet([entry()])).toBeNull();
    expect(tryQuiet([entry({ quiet: "siege" })])).toBe("siege");
    expect(tryQuiet([bugged, entry({ quiet: "update", afterUpdate: true })])).toBe("bug");
    expect(tryQuiet([entry({ quiet: "update", afterUpdate: true })])).toBe("update");
    expect(tryQuiet([bugged, entry()])).toBeNull();
    expect(bugWords(FLING_BUG)).toBe("Known bug: Flinger room in the Wasteland, fixed in 11.9");
  });

  it("never counts a player with only known-bug entries in the badge and Home", () => {
    expect(recentFlagged([flung], NOW)).toBe(0);
    expect(shownPlayers([flung, bluetenit()], false).map((p) => p.userid)).toEqual([552]);
  });
});

describe("the Flagged list", () => {
  it("shows one row per player in the server's order, with the totals", async () => {
    const { view } = await mount();
    const rows = [...view.element.querySelectorAll<HTMLElement>(".flagged-row")];
    expect(rows.map((row) => row.dataset["player"])).toEqual(["552", "77"]);
    const figures = [...view.element.querySelectorAll(".figure-value")].map((el) => el.textContent);
    // 2 players; 3 refused fights + 1 refused economy save; 2 economy saves
    // only logged; 1 tampered attack request; nothing tucked away.
    expect(figures).toEqual(["2", "4", "2", "1", "0"]);
    // Nobody waits behind Show all, so there is no button for it.
    expect(view.element.querySelector(".flagged-toggle")).toBeNull();
  });

  it("keeps a player with only tucked-away entries behind Show all, and counts real tries only", async () => {
    answers["GET /admin/flagged"] = [200, { error: 0, players: [stale, bluetenit(), saver] }];
    const { view } = await mount();
    const ids = () => [...view.element.querySelectorAll<HTMLElement>(".flagged-row")].map((row) => row.dataset["player"]);
    expect(ids()).toEqual(["552", "77"]);
    const figures = [...view.element.querySelectorAll(".figure-value")].map((el) => el.textContent);
    // Stale's 4 entries add nothing to the real figures; its 3 tries are tucked away.
    expect(figures).toEqual(["2", "4", "2", "1", "3"]);
    expect(view.element.querySelector(".flagged-toggle")!.textContent).toContain("1 player has only tucked-away entries");

    const toggle = view.element.querySelector<HTMLButtonElement>(".flagged-toggle button")!;
    expect(toggle.textContent).toBe("Show all 3 players");
    toggle.click();
    expect(ids()).toEqual(["31", "552", "77"]);
    const row = view.element.querySelector<HTMLElement>('.flagged-row[data-player="31"]')!;
    expect(row.classList.contains("is-quiet")).toBe(true);
    // No red or amber chip for it: only the grey ones saying why, and the retry folded.
    expect(row.querySelector(".flagged-count")).toBeNull();
    expect([...row.querySelectorAll(".flagged-quiet-count")].map((el) => el.textContent)).toEqual([
      "After an update ×2",
      "Siege only ×1",
    ]);
    expect(row.querySelector(".flagged-folded")!.textContent).toBe("1 retry folded in");

    view.element.querySelector<HTMLButtonElement>(".flagged-toggle button")!.click();
    expect(ids()).toEqual(["552", "77"]);
  });

  it("tucks a known bug's entries away behind Show all, labelled with the bug and the release that fixed it", async () => {
    answers["GET /admin/flagged"] = [200, { error: 0, players: [flung, bluetenit()] }];
    answers["GET /admin/flagged/44"] = [
      200,
      {
        error: 0,
        player: flung,
        history: [
          entry({ try: 0, time: ago(30), quiet: "bug", bug: FLING_BUG, fields: ["flingOverRoom"] }),
          entry({ try: 1, time: ago(90), quiet: "bug", bug: FLING_BUG, fields: ["flingOverRoom"], afterUpdate: true }),
          entry({ try: 2, time: ago(400), afterUpdate: true, quiet: "update" }),
        ],
      },
    ];
    const recent: number[] = [];
    const view = new FlaggedSection({
      say: () => undefined,
      onRecent: (n) => recent.push(n),
      openPlayer: () => undefined,
      openAttacks: () => undefined,
    });
    document.body.append(view.element);
    await view.refresh();
    // Not in the badge or Home, not shown by default; its 2 tries count as tucked away.
    expect(recent).toEqual([1]);
    const ids = () => [...view.element.querySelectorAll<HTMLElement>(".flagged-row")].map((row) => row.dataset["player"]);
    expect(ids()).toEqual(["552"]);
    const figures = [...view.element.querySelectorAll(".figure-value")].map((el) => el.textContent);
    expect(figures.at(-1)).toBe("2");
    view.element.querySelector<HTMLButtonElement>(".flagged-toggle button")!.click();
    expect(ids()).toEqual(["44", "552"]);

    const row = view.element.querySelector<HTMLDetailsElement>('.flagged-row[data-player="44"]')!;
    expect(row.classList.contains("is-quiet")).toBe(true);
    const chip = row.querySelector<HTMLElement>('.flagged-quiet-count[data-quiet="bug"]')!;
    expect(chip.textContent).toBe("Known bug: Flinger room in the Wasteland, fixed in 11.9 ×2");
    expect(chip.title).toContain("filled the Flinger to 2,250");

    row.open = true;
    row.dispatchEvent(new Event("toggle"));
    await settle();
    expect(row.querySelector(".flagged-tries")).toBeNull();
    const quiet = row.querySelector<HTMLDetailsElement>(".flagged-quiet")!;
    expect(quiet.querySelector("summary")!.textContent).toBe("Show 3 tucked-away entries (1 after an update, 2 from known bugs)");
    const marks = [...quiet.querySelectorAll<HTMLElement>(".flagged-mark")].map((el) => el.textContent);
    // Newest first; the second try also came soon after an update, and says so.
    expect(marks).toEqual([
      "Known bug: Flinger room in the Wasteland, fixed in 11.9",
      "After an update",
      "Known bug: Flinger room in the Wasteland, fixed in 11.9",
      "After an update",
    ]);
  });

  it("shows the two new signals as refused entries in plain words", async () => {
    const both = bluetenit({
      userid: 5,
      username: "Hand",
      counts: counts({ yardSave: 2, loot: 1 }),
      fields: [{ name: "r1", count: 1 }],
      tidy: { ...bluetenit().tidy, real: 2, realCounts: counts({ yardSave: 1, loot: 1 }), realFields: [{ name: "r1", count: 1 }], folded: 1 },
    });
    answers["GET /admin/flagged"] = [200, { error: 0, players: [both] }];
    const { view } = await mount();
    const row = view.element.querySelector<HTMLElement>('.flagged-row[data-player="5"]')!;
    const chips = [...row.querySelectorAll<HTMLElement>(".flagged-count")];
    expect(chips.map((el) => el.textContent)).toEqual(["Hand-made yard save ×1", "Claimed more loot than allowed ×1"]);
    expect(chips.every((el) => el.classList.contains("chip-bad"))).toBe(true);
    expect(row.querySelector(".flagged-field")!.textContent).toBe("Twigs");
    // The retried hand-made save counts once in Refused saves.
    expect(view.element.querySelectorAll(".figure-value")[1]!.textContent).toBe("2");
  });

  it("tells the Flagged tab and Home how many players were flagged this week", async () => {
    const recent: number[] = [];
    answers["GET /admin/flagged"] = [200, { error: 0, players: [stale, bluetenit(), saver] }];
    const view = new FlaggedSection({
      say: () => undefined,
      onRecent: (n) => recent.push(n),
      openPlayer: () => undefined,
      openAttacks: () => undefined,
    });
    await view.refresh();
    expect(recent).toEqual([2]);
  });

  it("folds a retry into one try with a count, and keeps tucked-away entries one click away", async () => {
    answers["GET /admin/flagged/552"] = [
      200,
      {
        error: 0,
        player: bluetenit(),
        history: [
          entry({ try: 0 }),
          entry({ try: 0, time: ago(9) }),
          entry({ try: 1, time: ago(60), afterUpdate: true, quiet: "update" }),
          entry({
            try: 2,
            time: ago(70),
            outcome: "flagged",
            quiet: "siege",
            fields: ["attackersiege"],
            message: "Attack save on base 1200 flagged (reject): disagrees with the replay on attackersiege [save 1200]",
          }),
        ],
      },
    ];
    const { view } = await mount();
    const row = view.element.querySelector<HTMLDetailsElement>('.flagged-row[data-player="552"]')!;
    row.open = true;
    row.dispatchEvent(new Event("toggle"));
    await settle();
    const tries = row.querySelector(".flagged-tries")!;
    expect(tries.children).toHaveLength(1);
    expect(tries.querySelector(".flagged-try-count")!.textContent).toBe("×2 tries");
    // Both tries are still there behind the count.
    expect(tries.querySelector(".flagged-retries")!.querySelectorAll(".flagged-entry")).toHaveLength(2);

    const quiet = row.querySelector<HTMLDetailsElement>(".flagged-quiet")!;
    expect(quiet.open).toBe(false);
    expect(quiet.querySelector("summary")!.textContent).toBe("Show 2 tucked-away entries (1 after an update, 1 siege only)");
    const marks = [...quiet.querySelectorAll<HTMLElement>(".flagged-mark")].map((el) => el.textContent);
    expect(marks).toEqual(["After an update", "Siege only"]);
  });

  it("makes each figure the sum of its colour of chips", async () => {
    const { view } = await mount();
    const figures = [...view.element.querySelectorAll(".figure-value")].map((el) => Number(el.textContent));
    const sum = (selector: string) =>
      [...view.element.querySelectorAll(selector)]
        .map((el) => Number(/×(\d+)/.exec(el.textContent ?? "")?.[1] ?? 1))
        .reduce((a, b) => a + b, 0);
    const saves = '.flagged-count:not([data-kind="attack"])';
    expect(sum(`${saves}.chip-bad`)).toBe(figures[1]);
    expect(sum(`${saves}.chip-warn`)).toBe(figures[2]);
    expect(sum('.flagged-count[data-kind="attack"]')).toBe(figures[3]);
  });

  it("counts refused saves per check, with what did not match and whose yards", async () => {
    const { view } = await mount();
    const [first, second] = [...view.element.querySelectorAll<HTMLElement>(".flagged-row")];
    const fight = first!.querySelector<HTMLElement>('.flagged-count[data-kind="fight"]')!;
    expect(fight.textContent).toBe("Fight ×3");
    expect(fight.classList.contains("chip-bad")).toBe(true);
    expect(first!.querySelector('.flagged-count[data-kind="economy"]')).toBeNull();
    const fields = [...first!.querySelectorAll(".flagged-field")].map((el) => el.textContent);
    expect(fields).toEqual(["Building health ×3", "Loot ×2", "Damage % ×2", "Champion HP"]);
    expect(first!.querySelector(".flagged-yards")!.textContent).toBe("yardlord (bot) · Descent yard 2 · base 999");

    expect(second!.querySelector('.flagged-count[data-kind="economy"][data-outcome="refused"]')!.textContent).toBe(
      "Economy ×1",
    );
    const logged = second!.querySelector<HTMLElement>('.flagged-count[data-kind="economy"][data-outcome="logged"]')!;
    expect(logged.textContent).toBe("Economy ×2 logged");
    expect(logged.classList.contains("chip-warn")).toBe(true);
    expect(second!.querySelector('.flagged-count[data-kind="attack"]')!.textContent).toBe("Tampered attack ×1");
    expect(second!.textContent).toContain("Banned");
    expect(second!.querySelector(".flagged-yards")!.textContent).toBe("Saver ×3");
  });

  it("loads every entry when a row opens, once", async () => {
    const { view } = await mount();
    const row = view.element.querySelector<HTMLDetailsElement>('.flagged-row[data-player="552"]')!;
    row.open = true;
    row.dispatchEvent(new Event("toggle"));
    await settle();
    const entries = [...row.querySelectorAll<HTMLElement>(".flagged-entry")];
    // Two tries on different yards: nothing folded, nothing tucked away.
    expect(row.querySelector(".flagged-quiet")).toBeNull();
    expect(entries).toHaveLength(2);
    expect(entries[0]!.textContent).toContain("Fight · Refused");
    expect(entries[0]!.textContent).toContain("yardlord");
    expect(entries[0]!.textContent).toContain("Bot");
    expect(entries[0]!.textContent).toContain("disagrees with the replay on damage");
    expect(entries[1]!.textContent).toContain("Fight · Logged");
    expect(entries[1]!.textContent).toContain("base 999");
    expect(entries[1]!.querySelector(".chip-warn")).not.toBeNull();

    row.open = false;
    row.dispatchEvent(new Event("toggle"));
    row.open = true;
    row.dispatchEvent(new Event("toggle"));
    await settle();
    expect(calls.filter((call) => call.path.endsWith("/admin/flagged/552"))).toHaveLength(1);
  });

  it("opens Find a player and the Attack log for the player", async () => {
    const { view, opened, attackLogs } = await mount();
    const row = view.element.querySelector<HTMLElement>('.flagged-row[data-player="552"]')!;
    const buttons = [...row.querySelectorAll<HTMLButtonElement>(".flagged-actions button")];
    buttons.find((b) => b.textContent === "Find a player")!.click();
    buttons.find((b) => b.textContent === "Attack log")!.click();
    expect(opened).toEqual([552]);
    expect(attackLogs).toEqual([552]);
  });

  it("says when nobody is flagged, and when the list cannot load", async () => {
    answers["GET /admin/flagged"] = [200, { error: 0, players: [] }];
    const { view } = await mount();
    expect(view.element.textContent).toContain("Nobody has been flagged.");

    answers["GET /admin/flagged"] = [500, { error: "boom" }];
    const other = new FlaggedSection({ say: () => undefined, openPlayer: () => undefined, openAttacks: () => undefined });
    await other.refresh();
    expect(other.element.querySelector(".form-error")!.textContent).toContain("Could not load the flagged players");
  });

  it("only ever reads", async () => {
    const { view } = await mount();
    const row = view.element.querySelector<HTMLDetailsElement>(".flagged-row")!;
    row.open = true;
    row.dispatchEvent(new Event("toggle"));
    await settle();
    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });
});
