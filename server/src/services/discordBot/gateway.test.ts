import { afterEach, describe, expect, test } from "bun:test";

import { FakeDiscord, fastClock } from "../../testing/fakeDiscord.js";
import { Gateway, INTENTS } from "./gateway.js";
import { makeDiscordRest } from "./rest.js";

let discord: FakeDiscord;
let gateway: Gateway | null = null;

const until = async (what: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error("waited too long");
    await Bun.sleep(5);
  }
};

const connect = (factor = 500) => {
  const clock = fastClock(factor);
  const seen = { events: [] as string[], states: [] as string[], sessions: 0 };
  const rest = makeDiscordRest({ token: discord.token, apiUrl: discord.apiUrl, clock });
  gateway = new Gateway({
    token: discord.token,
    info: () => rest.gateway(),
    clock,
    anyHost: true,
    onNewSession: () => void seen.sessions++,
    onEvent: (type, data) => void seen.events.push(type === "MESSAGE_CREATE" ? data.content : type),
    onState: (state, reason) => void seen.states.push(reason ? `${state}: ${reason}` : state),
  });
  gateway.start();
  return seen;
};
const ops = () => discord.frames.map((frame) => frame.op).filter((op) => op !== 1);

afterEach(() => {
  gateway?.stop();
  gateway = null;
  discord.stop();
});

describe("the live line to Discord", () => {
  test("signs in with only what it needs to read, and hears events as they happen", async () => {
    discord = new FakeDiscord();
    const seen = connect();
    await until(() => seen.events.includes("GUILD_CREATE"));
    expect(discord.frames.find((frame) => frame.op === 2)!.d.intents).toBe(INTENTS);
    expect(INTENTS).toBe(34_305);
    discord.say("5", "p1", "hello");
    await until(() => seen.events.includes("hello"));
    expect(seen.states).toEqual(["connected"]);
  });

  test("a dropped line is taken up where it stopped: nothing missed, no new sign-in", async () => {
    discord = new FakeDiscord();
    const seen = connect();
    await until(() => seen.events.includes("GUILD_CREATE"));
    discord.drop();
    discord.say("5", "p1", "while away");
    await until(() => seen.events.includes("while away"));
    expect(ops()).toEqual([2, 6]);
    expect(seen.sessions).toBe(1);
    expect(seen.events.filter((event) => event === "while away")).toHaveLength(1);
  });

  test("a lost session starts a new one", async () => {
    discord = new FakeDiscord();
    const seen = connect();
    await until(() => seen.sessions === 1);
    discord.drop(4000, true);
    await until(() => seen.sessions === 2);
    expect(ops()).toEqual([2, 6, 2]);
  });

  test("Discord's 'connect again' is followed with a resume", async () => {
    discord = new FakeDiscord();
    const seen = connect();
    await until(() => seen.sessions === 1);
    discord.sendAll({ op: 7 });
    await until(() => ops().length === 2);
    expect(ops()).toEqual([2, 6]);
  });

  test("answers heartbeats, and leaves a line that has gone silent", async () => {
    discord = new FakeDiscord();
    const seen = connect();
    await until(() => discord.frames.filter((frame) => frame.op === 1).length >= 2);
    expect(seen.states).toEqual(["connected"]);
    discord.deaf = true;
    await until(() => ops().includes(6));
    expect(seen.states.some((state) => state.includes("stopped answering"))).toBe(true);
  });

  test("message reading not switched on, or a wrong key: says so and does not try again", async () => {
    for (const [code, words] of [
      [4014, "Reading message content is not switched on"],
      [4004, "refused the bot's key"],
    ] as const) {
      discord = new FakeDiscord();
      discord.refuseIdentify = code;
      const seen = connect(5000);
      await until(() => seen.states.length > 0);
      await Bun.sleep(100);
      expect(seen.states).toHaveLength(1);
      expect(seen.states[0]).toContain(words);
      expect(ops()).toEqual([2]);
      gateway!.stop();
      discord.stop();
    }
    discord = new FakeDiscord();
  });

  test("keeps sign-ins in reserve, so the key is never cancelled", async () => {
    discord = new FakeDiscord();
    discord.sessionsLeft = 50;
    const seen = connect(5000);
    await until(() => seen.states.length > 1);
    expect(seen.states[0]).toContain("Too many sign-ins");
    expect(discord.frames).toHaveLength(0);
  });

  test("sends its key only to Discord's own address", async () => {
    discord = new FakeDiscord();
    const urls: string[] = [];
    const gate = new Gateway({
      token: "k",
      info: async () => ({ url: "wss://discord.gg.evil.example" }),
      clock: fastClock(1),
      connect: (url) => {
        urls.push(url);
        throw new Error("no");
      },
      onNewSession: () => undefined,
      onEvent: () => undefined,
      onState: () => undefined,
    });
    gate.start();
    await Bun.sleep(20);
    gate.stop();
    expect(urls).toEqual([]);
  });
});
