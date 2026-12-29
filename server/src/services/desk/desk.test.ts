import { afterEach, describe, expect, test } from "bun:test";

import { maskEmail, yardJobs } from "../admin/playerPage.js";
import { hearLooking, LOOK_MS, LOOKED_CHANNEL, noteLooked, resetDeskLook } from "./deskLook.js";
import { mintDeskTicket, redeemDeskTicket, sessionStillOn } from "./deskTicket.js";

const memory = () => {
  const values = new Map<string, string>();
  return {
    values,
    send: async (command: string, args: string[]): Promise<unknown> => {
      const value = values.get(args[0]!) ?? null;
      if (command === "SET") values.set(args[0]!, args[1]!);
      if (command === "GETDEL") values.delete(args[0]!);
      return value;
    },
  };
};

describe("the live line's ticket", () => {
  test("works once, never holds the session token, and ends with the session", async () => {
    const { values, send } = memory();
    values.set("user-token:game:a@b.c", "the-session-token");
    const ticket = await mintDeskTicket(send, 7, "user-token:game:a@b.c", "the-session-token");
    expect([...values.entries()].filter(([key]) => key.startsWith("desk:")).join()).not.toContain("the-session-token");
    const redeemed = await redeemDeskTicket(send, ticket);
    expect(redeemed).toMatchObject({ admin: 7 });
    expect(await redeemDeskTicket(send, ticket)).toBeNull();
    expect(await redeemDeskTicket(send, "../../x")).toBeNull();
    expect(await sessionStillOn(send, redeemed!)).toBe(true);
    values.set("user-token:game:a@b.c", "a-newer-sign-in");
    expect(await sessionStillOn(send, redeemed!)).toBe(false);
    values.delete("user-token:game:a@b.c");
    expect(await sessionStillOn(send, redeemed!)).toBe(false);
  });
});

describe("the player whose page is open", () => {
  afterEach(() => resetDeskLook());
  test("is told once for a burst; anyone else, or after the page closed, never", async () => {
    const said: string[] = [];
    resetDeskLook(async (channel, message) => void said.push(`${channel} ${message}`));
    noteLooked(5);
    hearLooking("5");
    noteLooked(5);
    noteLooked(5);
    noteLooked(6);
    noteLooked(5, Date.now() + LOOK_MS + 1);
    await Bun.sleep(2_100);
    expect(said).toEqual([`${LOOKED_CHANNEL} 5`]);
  });
});

describe("a player's page", () => {
  test("masks an email so it can be told apart but not used", () => {
    expect(maskEmail("puddle@example.com")).toBe("p•••••e@e•••••.com");
    expect(maskEmail("ab@x.org")).toBe("a•••••@x•••••.org");
    expect(maskEmail("nonsense")).toBe("•••••");
  });

  test("lists the running jobs, first to end first; a damaged building's timer waits", () => {
    const jobs = yardJobs({ 1: { t: 13, l: 2, cU: 100 }, 2: { t: 20, cB: 50 }, 3: { t: 21, l: 4, cF: 10 }, 4: { t: 22, l: 1 } }, { 3: 5 }, 1_000);
    expect(jobs).toEqual([
      { type: 21, level: 4, kind: "fortify", endsAt: null },
      { type: 20, level: 0, kind: "build", endsAt: "1970-01-01T00:17:30.000Z" },
      { type: 13, level: 2, kind: "upgrade", endsAt: "1970-01-01T00:18:20.000Z" },
    ]);
  });
});
