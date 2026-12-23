import { describe, expect, it } from "vitest";
import {
  invitedPays,
  inviteCard,
  inviteIndex,
  invitePayDetail,
  invitePayLabel,
  inviteSharePays,
  inviteState,
  inviteTag,
  type InviteDeal,
} from "./invite";
import { threadItems, threadList } from "./mailbox";
import type { MailItem } from "./mailbox";
import type { MailMessage } from "@/api/mail";

/** An invitation to move, and what the mailbox says about it (#205). */

const NOW = 1_800_000_000;
const DAY = 86_400;
const CELL = { col: 241, row: 208 };

const item = (type: string): MailItem => ({
  mine: false,
  notice: false,
  team: false,
  label: null,
  type,
  text: "",
  time: 0,
  cell: null,
  invite: null,
  defenceId: null,
  byUserId: null,
  attack: null,
});

describe("where an invitation stands", () => {
  it("reads the server's states, and a waiting one past its lapse as lapsed", () => {
    expect(inviteState(null, NOW)).toBeNull();
    expect(inviteState({ status: "requested", until: NOW + DAY }, NOW)).toBe("pending");
    expect(inviteState({ status: "requested", until: NOW }, NOW)).toBe("lapsed");
    expect(inviteState({ status: "requested", until: null }, NOW)).toBe("pending");
    expect(inviteState({ status: "accepted", until: NOW - DAY }, NOW)).toBe("accepted");
    expect(inviteState({ status: "rejected", until: null }, NOW)).toBe("declined");
    expect(inviteState({ status: "revoked", until: null }, NOW)).toBe("withdrawn");
    expect(inviteState({ status: "expired", until: null }, NOW)).toBe("lapsed");
    expect(inviteState({ status: "void", until: null }, NOW)).toBe("void");
    expect(inviteState({ status: "odd", until: null }, NOW)).toBeNull();
  });

  it("belongs to the thread's last invitation", () => {
    expect(inviteIndex([item("migraterequest"), item("message"), item("migraterequest"), item("message")])).toBe(2);
    expect(inviteIndex([item("message")])).toBe(-1);
  });

  it("tags the thread in the list", () => {
    expect(inviteTag("pending")).toEqual({ label: "Move invitation", tone: "info" });
    expect(inviteTag("accepted")).toEqual({ label: "Move accepted", tone: "good" });
    expect(inviteTag("void")).toEqual({ label: "Move invitation void", tone: "muted" });
  });
});

const DEAL: InviteDeal = { shared: true, price: 15_450_000, hostShiny: false };

describe("the invitation's card", () => {
  it("to the one invited, while it waits: what it costs, what happens, when to answer by, and the answers", () => {
    const card = inviteCard("pending", NOW + 6 * DAY, false, "Bramblefoot", CELL, NOW, DEAL);
    expect(card).toMatchObject({ label: "Waiting", tone: "info", canAnswer: true, canWithdraw: false });
    expect(card.detail).toContain("Bramblefoot invites you to move your main yard onto their outpost at (241, 208)");
    expect(card.detail).toContain(
      "for 15,450,000 of each resource (15M + 1% for each outpost you own). Bramblefoot pays their own share.",
    );
    expect(card.detail).toContain("Your outposts stay yours");
    expect(card.detail).toContain("(6 days left)");
  });

  it("one sent before both paid shows the old price, the invited player's alone", () => {
    const card = inviteCard("pending", NOW + 6 * DAY, false, "Bramblefoot", CELL, NOW, { ...DEAL, shared: false, price: 10_300_000 });
    expect(card.detail).toContain("for 10,300,000 of each resource (10M + 1% for each outpost you own). Your outposts stay yours");
    expect(card.detail).not.toContain("pays their own share");
  });

  it("to the one who invited, while it waits: that the outpost goes, and Withdraw", () => {
    const card = inviteCard("pending", NOW + DAY, true, "Bramblefoot", CELL, NOW, DEAL);
    expect(card).toMatchObject({ canAnswer: false, canWithdraw: true });
    expect(card.detail).toContain("Waiting for Bramblefoot to answer.");
    expect(card.detail).toContain("your outpost at (241, 208) and everything on it is replaced by their yard, and you pay 15,450,000 of each resource.");
  });

  it.each([
    ["accepted", false, "Accepted", "You moved your main yard to (241, 208)."],
    ["accepted", true, "Accepted", "Bramblefoot moved their main yard onto your outpost at (241, 208)."],
    ["declined", true, "Declined", "Bramblefoot declined. The outpost stays yours."],
    ["declined", false, "Declined", "You declined the invitation."],
    ["withdrawn", false, "Withdrawn", "Bramblefoot withdrew the invitation."],
    ["withdrawn", true, "Withdrawn", "You withdrew the invitation."],
    ["lapsed", false, "Lapsed", "so the invitation lapsed."],
    ["void", false, "Void", "The outpost at (241, 208) changed hands, so the invitation is void."],
  ] as const)("once %s (the sender: %s) it reads %s, with no buttons", (state, mine, label, words) => {
    const card = inviteCard(state, NOW - DAY, mine, "Bramblefoot", CELL, NOW, DEAL);
    expect(card.label).toBe(label);
    expect(card.detail).toContain(words);
    expect(card.canAnswer || card.canWithdraw).toBe(false);
  });

  it("tells the sender of one from before Beta 13 what they agreed to: Shiny, or nothing", () => {
    const detail = (deal: InviteDeal) => inviteCard("pending", NOW + DAY, true, "Bramblefoot", CELL, NOW, deal).detail;
    expect(detail({ shared: true, price: 750, hostShiny: true })).toContain("replaced by their yard, and you pay 750 Shiny.");
    expect(detail({ shared: false, price: null, hostShiny: false })).toContain("replaced by their yard. It lapses");
  });

  it("the price step: the button, what happens and why it costs that", () => {
    expect(invitePayLabel(DEAL)).toBe("Pay 15,450,000 of each resource");
    expect(invitePayDetail(DEAL, "Bramblefoot", CELL)).toBe(
      "Your main yard moves to (241, 208) at once. The price is 15M + 1% for each outpost you own. " +
        "Bramblefoot pays their own share. Your outposts stay yours, and wild monsters claim your old spot. It cannot be undone.",
    );
    expect(inviteSharePays(15_150_000)).toBe("15,150,000 of each resource (15M + 1% for each outpost you own)");
  });

  it("shows the base until the server has said the price", () => {
    expect(invitedPays({ ...DEAL, price: null })).toBe(15_000_000);
    expect(invitedPays({ ...DEAL, price: null, shared: false })).toBe(10_000_000);
  });
});

describe("the invitation as the routes give it", () => {
  const request: MailMessage = {
    threadid: 4,
    updatetime: NOW,
    userid: 77,
    targetid: 2505,
    messagetype: "migraterequest",
    subject: "Let's Join Forces",
    message: "Move your main yard next to mine.",
    coords: [241, 208],
    baseid: "2000241208",
    migratestate: "requested",
    migrateexpire: NOW + 7 * DAY,
    hostpayment: "resources",
    moveprice: 15_150_000,
  };

  it("the thread list carries the thread's invitation", () => {
    expect(threadList([request], {})[0]?.invite).toEqual({
      status: "requested",
      until: NOW + 7 * DAY,
      cell: CELL,
      shared: true,
      price: 15_150_000,
      hostShiny: false,
    });
    expect(threadList([{ ...request, hostpayment: "shiny", moveprice: 750 }], {})[0]?.invite).toMatchObject({
      price: 750,
      hostShiny: true,
    });
    expect(threadList([{ ...request, hostpayment: null, moveprice: null }], {})[0]?.invite).toMatchObject({
      shared: false,
      price: null,
    });
    expect(threadList([{ ...request, migratestate: null }], {})[0]?.invite).toBeNull();
  });

  it("the thread carries it on its message, and no notice's Show on map", () => {
    const [one] = threadItems([request], 2505);
    expect(one).toMatchObject({ label: "Invitation to move", cell: null, invite: { status: "requested", cell: CELL } });
    expect(threadItems([{ ...request, messagetype: "migraterevoke" }], 2505)[0]).toMatchObject({
      label: "Invitation withdrawn",
      invite: null,
    });
  });
});
