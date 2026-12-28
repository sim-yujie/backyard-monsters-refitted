import { describe, expect, mock, test } from "bun:test";
import { invitedMovePrice } from "../../game-rules/maproom/movePrice.js";

mock.module("../../server.js", () => ({ postgres: { em: {} }, redis: {} }));

const {
  INVITE_LIFETIME,
  chargeHost,
  hostShare,
  invitePriceChanged,
  inviteTooDear,
  InviteState,
  inviteAcceptRefusal,
  inviteRefusal,
  inviteSendRefusal,
  inviteState,
} = await import("./inviteRules.js");

/** The pure rules of an invitation to move (#205). */

const NOW = 1_800_000_000;
const ALICE = 2505;
const WORLD = "world-a";

const invite = (over: Record<string, unknown> = {}) => ({
  userid: ALICE,
  updatetime: NOW - 60,
  migratestate: "requested",
  ...over,
});

const hers = { saveuserid: ALICE, type: "outpost" };

describe("where an invitation stands", () => {
  test("waiting while it is young and the outpost is still its inviter's", () => {
    expect(inviteState(invite(), hers, NOW)).toBe(InviteState.REQUESTED);
  });

  test("lapsed 7 days after it was sent", () => {
    expect(inviteState(invite({ updatetime: NOW - INVITE_LIFETIME + 1 }), hers, NOW)).toBe(InviteState.REQUESTED);
    expect(inviteState(invite({ updatetime: NOW - INVITE_LIFETIME }), hers, NOW)).toBe(InviteState.EXPIRED);
  });

  test("void once the outpost is gone, someone else's, or no longer an outpost", () => {
    expect(inviteState(invite(), null, NOW)).toBe(InviteState.VOID);
    expect(inviteState(invite(), { saveuserid: 77, type: "outpost" }, NOW)).toBe(InviteState.VOID);
    expect(inviteState(invite(), { saveuserid: ALICE, type: "main" }, NOW)).toBe(InviteState.VOID);
  });

  test("an answer, a withdrawal or a written void stands whatever the outpost or the clock", () => {
    for (const stored of ["accepted", "rejected", "revoked", "void"]) {
      expect(inviteState(invite({ migratestate: stored, updatetime: 0 }), null, NOW)).toBe(stored as never);
    }
  });
});

describe("who may be invited", () => {
  const invited = { userid: 77, mapVersion: 2, worldid: WORLD };
  const send = (over: Record<string, unknown> = {}, player: Record<string, unknown> = {}) =>
    inviteSendRefusal({
      inviterId: ALICE,
      ownsOutpost: true,
      outpostWorld: WORLD,
      invited: { ...invited, ...player },
      ...over,
    });

  test("another Map Room 2 player in the outpost's world, in an alliance or not", () => {
    expect(send()).toBeNull();
  });

  test("refused, in this order: not the inviter's outpost, oneself, not Map Room 2, another world", () => {
    expect(send({ ownsOutpost: false }, { userid: ALICE })).toBe("notYourOutpost");
    expect(send({}, { userid: ALICE })).toBe("self");
    expect(send({}, { mapVersion: 1 })).toBe("notMapRoom2");
    expect(send({}, { worldid: "world-b" })).toBe("otherWorld");
    expect(send({ outpostWorld: null })).toBe("otherWorld");
  });
});

describe("whether the invited player may move now", () => {
  const accept = (over: Record<string, unknown> = {}, player: Record<string, unknown> = {}) =>
    inviteAcceptRefusal({
      invited: { userid: 77, mapVersion: 2, worldid: WORLD, ...player },
      outpostWorld: WORLD,
      cantMoveTill: 0,
      underAttack: false,
      hasHomeCell: true,
      now: NOW,
      ...over,
    });

  test("free to go", () => {
    expect(accept()).toBeNull();
    expect(accept({ cantMoveTill: NOW })).toBeNull();
  });

  test("each check, again at accept", () => {
    expect(accept({}, { mapVersion: 3 })).toBe("notMapRoom2");
    expect(accept({}, { worldid: "world-b" })).toBe("otherWorld");
    expect(accept({ cantMoveTill: NOW + 1 })).toBe("coolingDown");
    expect(accept({ hasHomeCell: false })).toBe("noHomeCell");
    expect(accept({ underAttack: true })).toBe("underAttack");
  });
});

describe("the refusals' words", () => {
  test("each side reads its own", () => {
    expect(inviteRefusal("shinyLocked", "inviter")).toEqual({
      error: 1,
      message: "Your Shiny is locked, so it cannot be spent. Nothing was sent.",
      reason: "shinyLocked",
    });
    expect(inviteRefusal("shinyLocked", "invitee").message).toContain("Nothing was charged.");
    expect(inviteRefusal("hostCantPay", "invitee").message).toBe(
      "They can't pay their share right now, so nothing was charged. Try again later."
    );
  });

  test("a cooldown says when it ends", () => {
    expect(inviteRefusal("coolingDown", "invitee", NOW, NOW + 5 * 3_600)).toEqual({
      error: 1,
      message: "You have already moved your main yard. Try again in 5 h.",
      reason: "coolingDown",
      retryat: NOW + 5 * 3_600,
    });
  });
});

describe("the price", () => {
  test("the invited player: 15M or 750 Shiny; 10M or 1,200 Shiny where only they pay", () => {
    expect(invitedMovePrice(true)).toEqual({ resources: 15_000_000, shiny: 750 });
    expect(invitedMovePrice(false)).toEqual({ resources: 10_000_000, shiny: 1_200 });
  });

  test("the inviter: the way they chose when sending", () => {
    expect(hostShare({ hostpayment: "resources", hostprice: 15_000_000 })).toEqual({ payment: "resources", amount: 15_000_000 });
    expect(hostShare({ hostpayment: "shiny", hostprice: 750 })).toEqual({ payment: "shiny", amount: 750 });
  });

  test("the inviter of an invitation already sent: never more than today's price, nor than they agreed to", () => {
    // Beta 13 to patch 13.7: 15M plus 1% for each outpost.
    for (const hostprice of [15_150_000, 18_000_000, 60_000_000])
      expect(hostShare({ hostpayment: "resources", hostprice })).toEqual({ payment: "resources", amount: 15_000_000 });
    expect(hostShare({ hostpayment: "resources", hostprice: 14_000_000 })).toEqual({ payment: "resources", amount: 14_000_000 });
    // Before Beta 13, no price kept.
    expect(hostShare({ hostpayment: "resources", hostprice: null })).toEqual({ payment: "resources", amount: 15_000_000 });
    expect(hostShare({ hostpayment: "shiny", hostprice: null })).toEqual({ payment: "shiny", amount: 750 });
    // Before both paid.
    expect(hostShare({ hostpayment: null })).toBeNull();
  });

  test("charging the inviter: all of it or nothing, and no Shiny from a locked account", () => {
    const purse = { credits: 800, resources: { r1: 17, r2: 17, r3: 17, r4: 17 } };
    const shiny = { payment: "shiny", amount: 750 } as const;
    const resources = { payment: "resources", amount: 15 } as const;
    expect(chargeHost(purse, resources, true)).toEqual({ credits: 800, resources: { r1: 2, r2: 2, r3: 2, r4: 2 } });
    expect(chargeHost(purse, { ...resources, amount: 18 }, false)).toBeNull();
    expect(chargeHost(purse, shiny, false)).toEqual({ credits: 50, resources: purse.resources });
    expect(chargeHost(purse, shiny, true)).toBeNull();
    expect(chargeHost({ ...purse, credits: 749 }, shiny, false)).toBeNull();
  });

  test("the words name the price, and that nothing was sent or charged", () => {
    expect(invitePriceChanged(15_000_000, "resources", "invitee")).toEqual({
      error: 1,
      message: "Your share is now 15,000,000 of each resource. Nothing was charged.",
      reason: "priceChanged",
      price: 15_000_000,
    });
    expect(invitePriceChanged(750, "shiny", "inviter").message).toBe("Your share is now 750 Shiny. Nothing was sent.");
    // 10,000 with no silo, and 2,000,000 for each outpost.
    const payer = (outposts: number) => ({ type: "main", resources: { r1: 1 }, outposts: Array(outposts).fill([0, 0, "1"]) });
    expect(inviteTooDear(15_000_000, "resources", payer(8), "invitee").message).toBe(
      "You need 15,000,000 of each resource for your share of the move. Nothing was charged."
    );
    expect(inviteTooDear(15_000_000, "resources", payer(3), "inviter").message).toBe(
      "Your share costs 15,000,000 of each resource, but you can store only 6,010,000 of each. Nothing was sent."
    );
    expect(inviteTooDear(750, "shiny", payer(3), "invitee")).toMatchObject({
      reason: "notEnoughShiny",
      message: "You need 750 Shiny for your share of the move. Nothing was charged.",
    });
  });
});
