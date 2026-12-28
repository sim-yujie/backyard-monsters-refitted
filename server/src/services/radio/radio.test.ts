import { describe, expect, test } from "bun:test";

import { discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { JOIN_SECONDS, radioSetup, SIGNALS_MOST, STALE_SECONDS } from "../../config/RadioTowerConfig.js";
import { FAKE_KEYS } from "../../testing/fakeDiscordLink.js";
import { ATTACK_NOTICE_TYPES } from "../maproom/v2/outpostNotices.js";
import { decide, type DecideInput } from "./decide.js";
import { discordCalls, type CallFetch } from "./discordCalls.js";
import { eventsOf, lookAt, type LookRow } from "./look.js";
import { countOne, localTime, newsExpiry, quietUntil, sentIn, zoneNamed, ZONES_MOST, zonesKept } from "./quiet.js";
import { hasRadioTower, RadioChangeSchema } from "./settings.js";
import { forgetSignals, signalAttack, signalFriend, signalMail, signalsWaiting, takeSignals } from "./signal.js";
import { setRadioOn } from "./state.js";
import { ATTACK_NOTICES } from "./store.js";
import { messageText, safe, testText, type AlertRow } from "./words.js";

/** The Radio Tower's rules that need no database (docs/design/radio-tower.md). */

const GAME = "https://play.example.test";
/** 28 Dec 2026, 12:00 UTC. */
const NOON = Date.UTC(2026, 11, 28, 12) / 1000;
const HOUR = 3600;
const MIDNIGHT = NOON + 12 * HOUR;

let ids = 0;
const alert = (kind: string, detail: unknown, at = NOON - 60, due_at = at): AlertRow => ({ id: ++ids, kind, at, due_at, expires_at: at + JOIN_SECONDS + STALE_SECONDS, detail });
const attack = (at?: number, due?: number) => alert("attacks", { what: "yard", subject: "Your yard was attacked", message: "Somebody took 5 Twigs." }, at, due);
const mail = (from: string, at?: number, due?: number) => alert("mail", { from }, at, due);
const built = (name = "Silo", at?: number, due?: number) => alert("buildings", { job: "upgrade", name, level: 3, place: "main" }, at, due);

const input = (extra: Partial<DecideInput> = {}): DecideInput => ({
  now: NOON,
  alerts: [attack()],
  kinds: ["attacks", "mail", "buildings"],
  daily: 10,
  quiet: { on: false, from: 1380, to: 480 },
  tz: "UTC",
  budget: { count: 0, endsAt: 0 },
  attackSentAt: null,
  seenAt: null,
  gameUrl: GAME,
  ...extra,
});

describe("the flag", () => {
  const env = { ...FAKE_KEYS, WEB_URL: `${GAME}/`, RADIO_TOWER: "on" };
  test("needs RADIO_TOWER=on and Connect Discord's keys", () => {
    expect(radioSetup(env)?.gameUrl).toBe(GAME);
    expect(radioSetup({ ...env, RADIO_TOWER: undefined })).toBeNull();
    expect(radioSetup({ ...env, DISCORD_LINK_BOT_TOKEN: undefined })).toBeNull();
  });
});

describe("quiet hours, in the player's time zone", () => {
  const night = { on: true, from: 1380, to: 480 };
  test("over midnight, by day, and none when start and end are the same", () => {
    const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h, m) / 1000;
    expect(quietUntil(at(23, 30), night, "UTC")).toBe(at(32));
    expect(quietUntil(at(7, 59), night, "UTC")).toBe(at(8));
    expect(quietUntil(at(8), night, "UTC")).toBeNull();
    expect(quietUntil(at(12), night, "Asia/Singapore")).toBeNull();
    // 23:30 in Singapore
    expect(quietUntil(at(15, 30), night, "Asia/Singapore")).toBe(at(24));
    expect(quietUntil(at(12), { on: true, from: 600, to: 780 }, "UTC")).toBe(at(13));
    expect(quietUntil(at(12), { on: true, from: 720, to: 720 }, "UTC")).toBeNull();
    expect(quietUntil(at(12), { ...night, on: false }, "UTC")).toBeNull();
  });
  test("the end is the time on the player's clock, also on the nights it jumps", () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const york = (iso: string, quiet = { on: true, from: 60, to: 480 }) => quietUntil(at(iso), quiet, "America/New_York");
    // 8 March 2026: 02:00 becomes 03:00. 01:30, until 08:00.
    expect(york("2026-03-08T06:30Z")).toBe(at("2026-03-08T12:00Z"));
    // An end of 02:30 is never on the clock: it ends as the clock jumps.
    expect(york("2026-03-08T06:30Z", { on: true, from: 60, to: 150 })).toBe(at("2026-03-08T07:00Z"));
    // 1 November 2026: 02:00 becomes 01:00. 00:30, until 08:00.
    expect(york("2026-11-01T04:30Z", { on: true, from: 0, to: 480 })).toBe(at("2026-11-01T13:00Z"));
    // 01:30 comes twice: the first still to come.
    expect(york("2026-11-01T04:30Z", { on: true, from: 0, to: 90 })).toBe(at("2026-11-01T05:30Z"));
    expect(quietUntil(at("2026-03-29T00:30Z"), { on: true, from: 0, to: 480 }, "Europe/Berlin")).toBe(at("2026-03-29T06:00Z"));
  });
  test("news has one end: two hours after its 30 minutes, or after the quiet hours that hold it", () => {
    expect(newsExpiry(NOON, { ...night, on: false }, "UTC")).toBe(NOON + JOIN_SECONDS + STALE_SECONDS);
    expect(newsExpiry(NOON, night, "UTC")).toBe(NOON + JOIN_SECONDS + STALE_SECONDS);
    expect(newsExpiry(NOON + 10 * HOUR, night, "UTC")).toBe(NOON + 20 * HOUR + STALE_SECONDS);
    expect(newsExpiry(NOON + 12 * HOUR, night, "UTC")).toBe(NOON + 20 * HOUR + STALE_SECONDS);
  });
  test("a day's messages end at a fixed second; another time zone counts from the next day", () => {
    const first = countOne({ count: 0, endsAt: 0 }, NOON, "UTC");
    expect(first).toEqual({ count: 1, endsAt: MIDNIGHT });
    expect(countOne(first, NOON + HOUR, "Asia/Singapore")).toEqual({ count: 2, endsAt: MIDNIGHT });
    expect(sentIn(first, MIDNIGHT)).toBe(0);
    // Midnight in Singapore is 16:00 UTC: the day after the change is a long one, never a short one.
    expect(countOne(first, MIDNIGHT, "Asia/Singapore")).toEqual({ count: 1, endsAt: MIDNIGHT + 40 * HOUR });
  });
  test("one name for a time zone, however it is written, and few are kept", () => {
    const zone = "America/Argentina/Buenos_Aires";
    const before = zonesKept();
    for (let i = 1; i < 200; i += 1) {
      const odd = [...zone].map((letter, at) => ((i >> at % 8) & 1 ? letter.toUpperCase() : letter.toLowerCase())).join("");
      expect(zoneNamed(odd)).toBe(zoneNamed(zone));
    }
    expect(zonesKept()).toBe(before);
    expect(RadioChangeSchema.parse({ tz: "asia/SINGAPORE" })).toEqual({ tz: "Asia/Singapore" });
    for (let i = 0; i < 2000; i += 1) localTime(NOON, `Etc/GMT${i % 2 ? "+" : "-"}${i % 12}`.toLowerCase().replace("g", i % 3 ? "g" : "G"));
    expect(zonesKept()).toBeLessThanOrEqual(ZONES_MOST);
  });
  test("the day is the player's own, and a made-up zone is refused", () => {
    expect(localTime(Date.UTC(2026, 11, 28, 17) / 1000, "Asia/Singapore").day).toBe("2026-12-29");
    expect(zoneNamed("Asia/Singapore")).toBe("Asia/Singapore");
    expect(zoneNamed("Moon/Base")).toBeNull();
    expect(zoneNamed("'; DROP")).toBeNull();
  });
});

describe("what becomes of waiting alerts", () => {
  test("the first attack goes at once; one soon after waits until 30 minutes have passed", () => {
    expect(decide(input())).toMatchObject({ do: "send", attack: true });
    const sent = NOON - 10 * 60;
    expect(decide(input({ attackSentAt: sent }))).toMatchObject({ do: "wait", until: sent + JOIN_SECONDS });
    expect(decide(input({ attackSentAt: NOON - JOIN_SECONDS }))).toMatchObject({ do: "send" });
  });
  test("buildings and mail wait their 30 minutes, and go along with an attack", () => {
    expect(decide(input({ alerts: [mail("a", NOON - 60, NOON + 100)] }))).toMatchObject({ do: "wait", until: NOON + 100 });
    const both = decide(input({ alerts: [mail("a", NOON - 60, NOON + 100), attack()] }));
    expect(both).toMatchObject({ do: "send", attack: true });
    expect((both as { content: string }).content).toContain("New message from a.");
  });
  test("nothing while the player is in the game, and what they saw there is dropped", () => {
    expect(decide(input({ seenAt: NOON - 30, alerts: [attack(NOON - 20)] }))).toMatchObject({ do: "wait", until: NOON + 45 });
    expect(decide(input({ seenAt: NOON - 30, alerts: [attack(NOON - 40)] }))).toEqual({ do: "drop" });
    expect(decide(input({ seenAt: NOON - 100, alerts: [attack(NOON - 90)] }))).toMatchObject({ do: "send" });
  });
  test("quiet hours hold attacks too, then everything comes as one message", () => {
    const quiet = { on: true, from: 660, to: 780 };
    expect(decide(input({ quiet }))).toMatchObject({ do: "wait", until: NOON + HOUR });
    const after = NOON + HOUR;
    const all = decide(input({ now: after, quiet, alerts: [attack(NOON, after), mail("a", NOON, after), built("Silo", NOON, after)] }));
    expect(all).toMatchObject({ do: "send", attack: true });
    const { content } = all as { content: string };
    expect(content.startsWith("**From your quiet hours:**")).toBe(true);
    for (const words of ["Your yard was attacked", "New message from a.", "Silo is now level 3."]) expect(content).toContain(words);
  });
  test("a kind switched off since is dropped", () => {
    expect(decide(input({ kinds: ["mail"] }))).toEqual({ do: "drop" });
  });
  test("too old is dropped, never sent late", () => {
    expect(decide(input({ alerts: [attack(NOON - JOIN_SECONDS - STALE_SECONDS)] }))).toEqual({ do: "drop" });
  });
  test("an event's or Protection's end that has passed is dropped", () => {
    expect(decide(input({ kinds: ["protection"], alerts: [alert("protection", { news: "protection", until: NOON })] }))).toEqual({ do: "drop" });
  });

  const sent = (count: number, endsAt = MIDNIGHT) => ({ budget: { count, endsAt } });
  for (const [daily, kept] of [
    [5, 2],
    [10, 3],
    [20, 5],
  ] as const) {
    test(`${daily} a day: the last ${kept} are for attacks`, () => {
      const others = (count: number) => decide(input({ daily, ...sent(count), alerts: [mail("a")] }));
      expect(others(daily - kept - 1)).toMatchObject({ do: "send" });
      expect((others(daily - kept - 1) as { content: string }).content).toContain("only attacks are sent");
      expect(others(daily - kept)).toEqual({ do: "drop" });
      const last = decide(input({ daily, ...sent(daily - 1) }));
      expect((last as { content: string }).content).toContain(`last alert today (${daily} of ${daily})`);
      expect(decide(input({ daily, ...sent(daily) }))).toEqual({ do: "drop" });
    });
  }
  test("a new day starts at nothing, and with attacks off no place is kept", () => {
    expect(decide(input(sent(10, NOON)))).toMatchObject({ do: "send" });
    expect(decide(input({ kinds: ["mail"], ...sent(9), alerts: [mail("a")] }))).toMatchObject({ do: "send" });
  });
});

describe("words", () => {
  test("a name cannot mention, link or format", () => {
    const nasty = "@everyone <@123> [x](https://evil.test) **b** `c`\n# d";
    const out = safe(nasty);
    expect(out).toBe("\\@everyone \\<\\@123\\> \\[x\\]\\(https\\:\\/\\/evil\\.test\\) \\*\\*b\\*\\* \\`c\\` \\# d");
    expect(messageText([mail(nasty)], GAME)).toContain(`New message from ${out}.`);
  });
  test("every message links to the game and says where to turn alerts off", () => {
    for (const text of [messageText([attack()], GAME), testText(GAME)]) {
      expect(text).toContain(`<${GAME}>`);
      expect(text).toContain("To change or turn off alerts, tap the Radio Tower in your yard.");
    }
  });
  test("many attacks and buildings are counted; the text stays inside Discord's limit", () => {
    const outpost = (n: number) => alert("attacks", { what: "outpost", subject: `Outpost ${n}`, message: "x" });
    const text = messageText([attack(), attack(), outpost(1), outpost(2), outpost(3)], GAME);
    expect(text).toContain("**You were attacked 5 times:** your yard twice and your outposts 3 times.");
    const long = Array.from({ length: 3 }, () => alert("attacks", { what: "yard", subject: "S", message: "!".repeat(900) }));
    expect(messageText(long, GAME).length).toBeLessThanOrEqual(2000);
  });
  test("so many that older ones were not kept: at least", () => {
    expect(messageText(Array.from({ length: 100 }, () => attack()), GAME)).toContain("**You were attacked at least 100 times:**");
    expect(messageText(Array.from({ length: 100 }, () => built()), GAME)).toContain("At least 100 upgrades finished.");
    expect(messageText(Array.from({ length: 99 }, () => built()), GAME)).toContain("99 upgrades finished.");
  });
  test("one attack with endless text still fits", () => {
    expect(messageText([alert("attacks", { what: "yard", subject: "S", message: "!".repeat(3000) })], GAME).length).toBeLessThanOrEqual(2000);
  });
});

describe("looking at a yard", () => {
  const row = (extra: Partial<LookRow> = {}): LookRow => ({
    baseid: "1",
    type: "main",
    savetime: NOON - 2 * HOUR,
    createtime: NOON - 90 * 24 * HOUR,
    buildinghealthdata: {},
    buildingdata: {
      "1": { id: 1, t: 6, X: 0, Y: 0, l: 2, cU: HOUR } as never,
      "2": { id: 2, t: 20, X: 0, Y: 200, l: 1, cU: 3 * HOUR } as never,
    },
    ...extra,
  });
  const look = (rows: LookRow[], kinds: string[], since = NOON - 2 * HOUR) => lookAt(rows, kinds, since, NOON, []);

  test("tells what ended since, once, and when the next one ends; the yard is not touched", () => {
    const yard = row();
    const before = structuredClone(yard);
    const { found, next } = look([yard], ["buildings"]);
    expect(found).toEqual([{ key: "main:1:upgrade:3", kind: "buildings", at: NOON - HOUR, detail: { job: "upgrade", name: "Storage Silo", level: 3, place: "main" } }]);
    expect(next).toBe(NOON + HOUR);
    expect(look([yard], ["buildings"], NOON - HOUR).found).toEqual([]);
    expect(yard).toEqual(before);
  });
  test("a damaged building's job waits", () => {
    const { found } = look([row({ buildinghealthdata: { "1": 1 } })], ["buildings"]);
    expect(found.some((one) => (one.detail as { name: string }).name === "Storage Silo")).toBe(false);
  });
  test("with nothing to come there is no next look", () => {
    expect(look([row({ buildingdata: {} })], ["buildings"])).toMatchObject({ found: [], next: null });
  });
  test("so are they when only one of them has a job", () => {
    const rows = [row({ buildingdata: {}, owned: 1600 }), row({ type: "outpost", baseid: "10000100010", buildingdata: { "1": { id: 1, t: 6, X: 0, Y: 0, l: 1, cU: 2 * HOUR + 5 } as never } })];
    expect(look(rows, ["buildings"]).next).toBe(NOON + 600);
  });
  test("many outposts are looked at every ten minutes at most", () => {
    const many = Array.from({ length: 201 }, (_, i) => row({ type: "outpost", baseid: String(i), buildingdata: { "1": { id: 1, t: 6, X: 0, Y: 0, l: 1, cU: 2 * HOUR + 5 + i } as never } }));
    expect(look([row({ buildingdata: {}, owned: 201 }), ...many], ["buildings"]).next).toBe(NOON + 600);
    expect(look(many.slice(0, 2), ["buildings"]).next).toBe(NOON + 60);
  });
  test("Protection is told an hour before it ends", () => {
    const { found } = look([row({ buildingdata: {}, protected: NOON + HOUR - 5 })], ["protection"]);
    expect(found).toMatchObject([{ kind: "protection", at: NOON - 5 }]);
    expect(look([row({ buildingdata: {}, protected: NOON + 2 * HOUR })], ["protection"])).toMatchObject({ found: [], next: NOON + HOUR });
  });
  test("monsters: a level trained, a champion hungry and an egg to come", () => {
    const { found, next } = look(
      [
        row({
          buildingdata: {},
          academy: { C1: { level: 2, time: NOON - 30 } } as never,
          champion: JSON.stringify([{ t: 1, l: 1, status: 0, ft: NOON - 20 }, { t: 2, l: 1, status: 3, ft: NOON + 500 }]),
        }),
      ],
      ["monsters"]
    );
    expect(found.map((one) => (one.detail as { news: string }).news)).toEqual(["train", "hungry"]);
    expect(found[0]!.detail).toMatchObject({ level: 3 });
    expect(next).toBe(NOON + 500);
  });
  test("events: the start, and a day before the end of a long one", () => {
    const shown = [{ event: { title: "Hunt" }, window: { startsAt: NOON, endsAt: NOON + 72 * HOUR } }] as never;
    expect(eventsOf(NOON, shown).map((one) => one.at)).toEqual([NOON, NOON + 48 * HOUR]);
    expect(lookAt([], ["events"], NOON - 1, NOON, []).next).toBe(NOON + 6 * HOUR);
  });
});

describe("the window's changes", () => {
  test("only known kinds, limits and minutes", () => {
    expect(RadioChangeSchema.parse({ kinds: '{"mail":false}', quiet: '{"on":true,"from":0,"to":1439}', daily: 20 })).toEqual({
      kinds: { mail: false },
      quiet: { on: true, from: 0, to: 1439 },
      daily: 20,
    });
    for (const bad of [{ daily: 7 }, { kinds: { spam: true } }, { quiet: { on: true, from: 0, to: 1440 } }, { tz: "Moon/Base" }, { paused: null }]) {
      expect(RadioChangeSchema.safeParse(bad).success).toBe(false);
    }
  });
  test("a tower counts once it is built, damaged or not", () => {
    const tower = (extra: object) => ({ buildingdata: { "9": { id: 9, t: 113, X: 0, Y: 0, ...extra } as never }, savetime: NOON });
    expect(hasRadioTower(tower({ l: 1 }), NOON)).toBe(true);
    expect(hasRadioTower({ ...tower({ l: 1 }), buildinghealthdata: { "9": 0 } }, NOON)).toBe(true);
    expect(hasRadioTower(tower({ cB: 300 }), NOON)).toBe(false);
    expect(hasRadioTower(tower({ cB: 300 }), NOON + 301)).toBe(true);
    expect(hasRadioTower(null, NOON)).toBe(false);
  });
});

describe("Discord's limits", () => {
  const config = discordLinkSetup({ ...FAKE_KEYS, WEB_URL: GAME }).config;
  const rig = (answers: (() => Response | Promise<Response>)[]) => {
    let clock = 1_000_000;
    const asked: { url: string; init: RequestInit; at: number }[] = [];
    const fetch: CallFetch = async (url, init) => {
      asked.push({ url, init, at: clock });
      return (answers.length > 1 ? answers.shift()! : answers[0]!)();
    };
    const calls = discordCalls({ config: () => config, fetch, nowMs: () => clock, sleep: async (ms) => void (clock += ms) });
    return { calls, asked, pass: (seconds: number) => (clock += seconds * 1000) };
  };
  const send = (calls: ReturnType<typeof rig>["calls"], nonce = "n") => calls.send(async (go) => void go({ channel: "5", content: "hi", nonce }));
  const answer = (status: number, body: object = {}, headers: Record<string, string> = {}) => () => Response.json(body, { status, headers });

  test("a message pings nobody, shows no preview and carries a nonce", async () => {
    const { calls, asked } = rig([answer(200)]);
    expect((await send(calls, "radio-1")).kind).toBe("ok");
    expect(JSON.parse(String(asked[0]!.init.body))).toEqual({ content: "hi", nonce: "radio-1", enforce_nonce: true, allowed_mentions: { parse: [] }, flags: 4 });
    expect(asked[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });
  test("20 calls a second at most", async () => {
    const { calls, asked } = rig([answer(200)]);
    for (let i = 0; i < 41; i += 1) await send(calls, `n${i}`);
    expect(asked[40]!.at - asked[0]!.at).toBeGreaterThanOrEqual(2000);
  });
  test("a limit on one chat waits as told; one for the whole bot stops everything", async () => {
    const one = rig([answer(429, { retry_after: 7 }, { "retry-after": "7" })]);
    expect(await send(one.calls)).toEqual({ kind: "later", seconds: 7, asked: true });
    expect(one.calls.rest()).toBe(0);
    const all = rig([answer(429, { retry_after: 9, global: true }, { "retry-after": "9" })]);
    await send(all.calls);
    expect(all.calls.rest()).toBeGreaterThan(8);
    expect((await send(all.calls)).kind).toBe("later");
    expect(all.asked.length).toBe(1);
  });
  test("a refused token stops all calls for an hour", async () => {
    const { calls, asked } = rig([answer(401)]);
    expect((await send(calls)).kind).toBe("later");
    expect(calls.rest()).toBeGreaterThan(3500);
    await send(calls);
    expect(asked.length).toBe(1);
  });
  test("50 refusals in ten minutes stop all calls for half an hour, far under Discord's 10,000", async () => {
    const { calls, asked } = rig([answer(403, { code: 50001 })]);
    for (let i = 0; i < 60; i += 1) await send(calls);
    expect(asked.length).toBe(50);
    expect(calls.rest()).toBeGreaterThan(1700);
  });
  test("three failures in a row rest a minute, and longer each time after", async () => {
    const { calls, asked, pass } = rig([answer(500)]);
    for (let i = 0; i < 5; i += 1) expect(["unsure", "later"]).toContain((await send(calls)).kind);
    expect(asked.length).toBe(3);
    pass(61);
    await send(calls);
    expect(calls.rest()).toBeGreaterThan(110);
  });
  test("no connection is surely not sent; a cut one is unsure", async () => {
    const fail = (code: string) => () => Promise.reject(Object.assign(new Error("x"), { code }));
    expect(await send(rig([fail("ConnectionRefused")]).calls)).toEqual({ kind: "later", seconds: null, asked: true });
    expect(await send(rig([fail("ECONNRESET")]).calls)).toEqual({ kind: "unsure" });
  });
  test("chats open one every two seconds, and ten minutes apart once Discord says it is too fast", async () => {
    const { calls, pass } = rig([answer(403, { code: 40003 })]);
    const open = () => calls.open(async (go) => void go({ account: "9" }));
    expect(calls.openIn()).toBe(0);
    await open();
    expect(calls.openIn()).toBeGreaterThan(590);
    const fine = rig([answer(200, { id: "7" })]);
    await fine.calls.open(async (go) => void go({ account: "9" }));
    expect(fine.calls.openIn()).toBeGreaterThan(1.9);
    fine.pass(3);
    expect(fine.calls.openIn()).toBe(0);
    pass(1);
  });
  test("the whole bot's rest that begins while a call has its last word holds that call too", async () => {
    let refuse = (_: Response) => {};
    const { calls, asked } = rig([() => new Promise<Response>((done) => (refuse = done)), answer(200)]);
    const first = send(calls);
    while (asked.length === 0) await Bun.sleep(1);
    const second = calls.send(async (go) => {
      refuse(answer(401)());
      await first;
      go({ channel: "5", content: "hi", nonce: "m" });
    });
    expect(await second).toMatchObject({ kind: "later", asked: false });
    expect(asked.length).toBe(1);
  });
  test("calls whose last word took long still start one by one", async () => {
    const { calls, asked, pass } = rig([answer(200)]);
    await Promise.all(Array.from({ length: 6 }, (_, i) => calls.send(async (go) => { await Bun.sleep(2); if (i === 0) pass(5); go({ channel: "5", content: "hi", nonce: `n${i}` }); })));
    for (let i = 1; i < 6; i += 1) expect(asked[i]!.at - asked[i - 1]!.at).toBeGreaterThanOrEqual(50);
  });
  test("two who ask to open a chat at once: only one opens", async () => {
    const { calls, asked } = rig([answer(200, { id: "7" })]);
    const open = () => calls.open(async (go) => void go({ account: "9" }));
    const both = await Promise.all([open(), open()]);
    expect(both.map((one) => one.kind)).toEqual(["ok", "later"]);
    expect(asked.length).toBe(1);
  });
  test("a last word that fails holds nobody up", async () => {
    const { calls } = rig([answer(200)]);
    expect(await calls.send(async () => { throw new Error("no lock"); })).toEqual({ kind: "stopped" });
    expect((await send(calls)).kind).toBe("ok");
  });
});

describe("news from the game", () => {
  test("only waits in memory, a bounded number of it, and none while switched off", () => {
    setRadioOn(false);
    signalMail(5, { from: "Zed" }, 100);
    expect(signalsWaiting()).toBe(0);
    setRadioOn(true);
    for (let i = 0; i < SIGNALS_MOST + 5; i += 1) signalAttack(`notice-${i}`, 100);
    signalFriend(5, { news: "request", name: "Yan" }, 100);
    expect(signalsWaiting()).toBe(SIGNALS_MOST);
    expect(takeSignals(2)).toEqual([{ notice: "notice-0", at: 100 }, { notice: "notice-1", at: 100 }]);
    forgetSignals();
    setRadioOn(false);
  });
  test("every attack notice has its words", () => {
    expect(new Set(Object.keys(ATTACK_NOTICES))).toEqual(new Set(ATTACK_NOTICE_TYPES));
  });
});
