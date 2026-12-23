import { describe, expect, mock, test } from "bun:test";

mock.module("../../server.js", () => ({ postgres: { em: {} }, redis: {} }));

const {
  INVITE_LIFETIME,
  chargeHost,
  hostShare,
  invitePriceChanged,
  inviteTooDear,
  invitedPrice,
  viewerPrice,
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
    expect(inviteRefusal("shinyGone", "inviter")).toEqual({
      error: 1,
      message:
        "Moves can no longer be paid with Shiny, only with resources. Nothing was sent. Reload the game to see the new price.",
      reason: "shinyGone",
    });
    expect(inviteRefusal("shinyGone", "invitee").message).toContain("Nothing was charged.");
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

describe("the price (Beta 13)", () => {
  test("the invited player: 15M plus 1% for each of their outposts; 10M where only they pay", () => {
    expect(invitedPrice({ hostpayment: "resources" }, 0)).toBe(15_000_000);
    expect(invitedPrice({ hostpayment: "resources" }, 300)).toBe(60_000_000);
    expect(invitedPrice({ hostpayment: "shiny" }, 1)).toBe(15_150_000);
    expect(invitedPrice({ hostpayment: null }, 10)).toBe(11_000_000);
  });

  test("the inviter: by the outposts they own now, at most the price they were shown when sending", () => {
    const invite = { hostpayment: "resources", hostprice: 15_450_000 };
    expect(hostShare(invite, 3)).toEqual({ resources: 15_450_000 });
    expect(hostShare(invite, 200)).toEqual({ resources: 15_450_000 });
    expect(hostShare(invite, 1)).toEqual({ resources: 15_150_000 });
  });

  test("the inviter of an invitation from before Beta 13 pays what they agreed to, whatever they own", () => {
    expect(hostShare({ hostpayment: "resources", hostprice: null }, 300)).toEqual({ resources: 15_000_000 });
    expect(hostShare({ hostpayment: "shiny", hostprice: null }, 300)).toEqual({ shiny: 750 });
    expect(hostShare({ hostpayment: null }, 300)).toBeNull();
  });

  test("charging the inviter: all of it or nothing, and no Shiny from a locked account", () => {
    const purse = { credits: 800, resources: { r1: 17, r2: 17, r3: 17, r4: 17 } };
    expect(chargeHost(purse, { resources: 15 }, false)).toEqual({ credits: 800, resources: { r1: 2, r2: 2, r3: 2, r4: 2 } });
    expect(chargeHost(purse, { resources: 18 }, false)).toBeNull();
    expect(chargeHost(purse, { shiny: 750 }, false)).toEqual({ credits: 50, resources: purse.resources });
    expect(chargeHost(purse, { shiny: 750 }, true)).toBeNull();
    expect(chargeHost({ ...purse, credits: 749 }, { shiny: 750 }, false)).toBeNull();
  });

  test("each reader is told their own side only", () => {
    const invite = { targetid: 77, hostpayment: "resources", hostprice: 18_000_000 };
    expect(viewerPrice(invite, { userid: 77, outposts: 100 })).toBe(30_000_000);
    expect(viewerPrice(invite, { userid: 2505, outposts: 20 })).toBe(18_000_000);
    expect(viewerPrice({ ...invite, hostpayment: "shiny" }, { userid: 2505, outposts: 20 })).toBe(750);
    expect(viewerPrice({ ...invite, hostpayment: null }, { userid: 2505, outposts: 20 })).toBeNull();
  });

  test("the words name the new price and why; an old page is told to reload", () => {
    expect(invitePriceChanged(15_450_000, 15_000_000, "invitee", false)).toEqual({
      error: 1,
      message: "Your share is now 15,450,000 of each resource (15M + 1% for each of your 3 outposts). Nothing was charged.",
      reason: "priceChanged",
      price: 15_450_000,
    });
    expect(invitePriceChanged(15_450_000, 15_000_000, "inviter", true).message).toBe(
      "Your share is now 15,450,000 of each resource (15M + 1% for each of your 3 outposts). Nothing was sent. Reload the game to go on."
    );
    // 10,000 with no silo, and 2,000,000 for each outpost.
    const payer = (outposts: number) => ({ type: "main", resources: { r1: 1 }, outposts: Array(outposts).fill([0, 0, "1"]) });
    expect(inviteTooDear(15_450_000, payer(8)).message).toBe(
      "You need 15,450,000 of each resource for your share of the move."
    );
    expect(inviteTooDear(15_450_000, payer(3)).message).toBe(
      "Your share costs 15,450,000 of each resource, but you can store only 6,010,000 of each."
    );
  });
});
