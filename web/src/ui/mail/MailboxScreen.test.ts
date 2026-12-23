// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InviteAnswer, MailApi, MailMessage, MailTarget, Outgoing, SendResult } from "@/api/mail";
import { MailboxScreen, type MailboxScreenOptions } from "./MailboxScreen";
import { ApiError } from "@/api/http";
import { spokenText } from "@/ui/resourceIcon";

/**
 * The mailbox screen (#193) over a fake mail API: the list, a thread, a
 * notice, a reply, a new message and Block, each against what the routes
 * would answer.
 */

const ME = 2505;
const NOW = 1_800_000_000;

const message = (overrides: Partial<MailMessage> = {}): MailMessage => ({
  threadid: 1,
  updatetime: NOW - 600,
  userid: 77,
  targetid: ME,
  messagetype: "message",
  unread: 0,
  subject: "Hello",
  message: "Hi there",
  messagecount: 1,
  ...overrides,
});

interface FakeApi extends MailApi {
  sent: Outgoing[];
  blocked: number[];
  proposed: { baseid: string; message: string }[];
  /** Invitations answered (#205): accepted at a price, or declined. */
  answered: { threadid: number; price: number | "declined" }[];
  sendResult: SendResult;
  answerResult: InviteAnswer;
  lists: MailMessage[][];
}

const fakeApi = (
  lists: MailMessage[][],
  threads: Record<number, MailMessage[]>,
  targets: Record<string, MailTarget> = { "77": { first_name: "Bramblefoot" }, "88": { first_name: "Acorn" } },
): FakeApi => {
  const api: FakeApi = {
    sent: [],
    blocked: [],
    proposed: [],
    answered: [],
    sendResult: { ok: true, threadid: 1 },
    answerResult: { ok: true, coords: [241, 208] },
    lists,
    // Each fetch answers the next list, the last one for ever after.
    threads: vi.fn(async () => (api.lists.length > 1 ? api.lists.shift()! : api.lists[0]!)),
    targets: vi.fn(async () => targets),
    thread: vi.fn(async (threadid: number) => threads[threadid] ?? []),
    send: vi.fn(async (outgoing: Outgoing) => {
      api.sent.push(outgoing);
      return api.sendResult;
    }),
    requestTruce: vi.fn(async (baseid: string, text: string) => {
      api.proposed.push({ baseid, message: text });
      return api.sendResult;
    }),
    block: vi.fn(async (threadid: number) => {
      api.blocked.push(threadid);
    }),
    acceptInvite: vi.fn(async (threadid: number, price: number) => {
      api.answered.push({ threadid, price });
      return api.answerResult;
    }),
    declineInvite: vi.fn(async (threadid: number) => {
      api.answered.push({ threadid, price: "declined" });
      return api.answerResult;
    }),
  };
  return api;
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

const openScreen = async (api: MailApi, overrides: Partial<MailboxScreenOptions> = {}) => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const onUnreadChange = vi.fn();
  const screen = new MailboxScreen({ api, myId: () => ME, now: () => NOW, onUnreadChange, ...overrides }).mount(host);
  await screen.open();
  await settle();
  return { screen, host, onUnreadChange };
};

const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(".mail-row")];
const click = (node: Element | null | undefined) => (node as HTMLElement).click();
const type = (field: HTMLTextAreaElement | HTMLInputElement, value: string) => {
  field.value = value;
  field.dispatchEvent(new Event("input"));
};

const notice = message({
  threadid: 2,
  userid: 0,
  messagetype: "outpostattacked",
  subject: "Your outpost was attacked",
  message: "Acorn attacked your outpost at (241, 208).",
  unread: 1,
  updatetime: NOW - 60,
  coords: [241, 208],
});

describe("the mailbox screen", () => {
  it("lists the threads newest first, marks the unread, and reports how many are", async () => {
    const api = fakeApi([[message(), notice]], {});
    const { host, onUnreadChange } = await openScreen(api);

    expect(rows(host).map((row) => row.dataset["thread"])).toEqual(["2", "1"]);
    expect(rows(host)[0]?.classList.contains("mail-row--unread")).toBe(true);
    expect(rows(host)[0]?.classList.contains("mail-row--notice")).toBe(true);
    expect(rows(host)[0]?.textContent).toContain("Backyard Monsters");
    expect(rows(host)[1]?.textContent).toContain("Bramblefoot");
    expect(onUnreadChange).toHaveBeenLastCalledWith(1);
  });

  it("reads a notice: no reply, Show on map, and the thread no longer unread", async () => {
    const onShowOnMap = vi.fn();
    const api = fakeApi([[message(), notice]], { 2: [notice] });
    const { host, onUnreadChange } = await openScreen(api, { onShowOnMap });

    click(rows(host)[0]);
    await settle();
    expect(api.thread).toHaveBeenCalledWith(2);
    expect(host.querySelector(".mail-writer")).toBeNull();
    expect(host.querySelector(".mail-block")).toBeNull();
    expect(host.querySelector(".mail-message--notice")?.textContent).toContain("attacked your outpost");
    click(host.querySelector(".mail-message__map"));
    expect(onShowOnMap).toHaveBeenCalledWith({ col: 241, row: 208 });
    expect(rows(host)[0]?.classList.contains("mail-row--unread")).toBe(false);
    expect(onUnreadChange).toHaveBeenLastCalledWith(0);
  });

  it("reads a Map Room 1 yard's defence notice: no reply, no Show on map (#242)", async () => {
    const defended = message({
      threadid: 3,
      userid: 0,
      messagetype: "yardattacked",
      subject: "Kai_Builds attacked your yard",
      message: "It was left 40% damaged, and nothing was looted.",
      unread: 1,
      updatetime: NOW - 30,
      coords: [0, 0],
    });
    const api = fakeApi([[defended]], { 3: [defended] });
    const { host } = await openScreen(api, { onShowOnMap: vi.fn() });

    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-message--notice")?.textContent).toContain("40% damaged");
    expect(host.querySelector(".mail-writer")).toBeNull();
    expect(host.querySelector(".mail-message__map")).toBeNull();
  });

  describe("a Map Room 2 yard's defence notice (#363)", () => {
    const defended = message({
      threadid: 4,
      userid: 0,
      messagetype: "yardattacked",
      subject: "Kai_Builds attacked your yard",
      message: "It was left 63% damaged, and 1,234 Twigs were looted.",
      unread: 1,
      updatetime: NOW - 30,
      replayid: 41,
    });
    const openNotice = async (overrides: Partial<MailboxScreenOptions>, notice: MailMessage = defended) => {
      const api = fakeApi([[notice]], { 4: [notice] });
      const opened = await openScreen(api, overrides);
      click(rows(opened.host)[0]);
      await settle();
      return opened;
    };

    it("offers Watch, which plays its own defence, and Defences, which opens the list", async () => {
      const onWatchDefence = vi.fn(async () => null);
      const onOpenDefences = vi.fn();
      const { host } = await openNotice({ onWatchDefence, onOpenDefences });

      const watch = host.querySelector<HTMLButtonElement>(".mail-message__watch");
      expect(watch?.textContent).toBe("Watch");
      click(watch);
      expect(onWatchDefence).toHaveBeenCalledWith(41);
      await settle();
      expect(watch?.disabled).toBe(false);
      click(host.querySelector(".mail-message__defences"));
      expect(onOpenDefences).toHaveBeenCalledTimes(1);
    });

    it("says why in Watch's place when the replay cannot be played", async () => {
      const onWatchDefence = vi.fn(async () => "Recorded before beta 10");
      const { host } = await openNotice({ onWatchDefence, onOpenDefences: vi.fn() });

      click(host.querySelector(".mail-message__watch"));
      await settle();
      expect(host.querySelector(".mail-message__watch")).toBeNull();
      expect(host.querySelector(".mail-message__defence-note")?.textContent).toBe(
        "Recorded before beta 10",
      );
      expect(host.querySelector(".mail-message__defences")).not.toBeNull();
    });

    it("offers neither on a notice with no defence kept (Map Room 1), nor where the scene has no Defences", async () => {
      const plain = { ...defended, replayid: null };
      const first = await openNotice({ onWatchDefence: vi.fn(), onOpenDefences: vi.fn() }, plain);
      expect(first.host.querySelector(".mail-message__defence")).toBeNull();

      const second = await openNotice({});
      expect(second.host.querySelector(".mail-message__defence")).toBeNull();
    });
  });

  it("shows an attack notice's numbers as icons, the sentence kept as their tooltip (less-text job 3)", async () => {
    const defended = message({
      threadid: 7,
      userid: 0,
      messagetype: "yardattacked",
      subject: "Kai_Builds attacked your yard",
      message: "It was left 63% damaged. 1,234 Twigs and 500 Goo were looted.",
      unread: 1,
      updatetime: NOW - 30,
      attackstats: { damage: 63, loot: { r1: 1234, r4: 500 }, housedLost: 9 },
    });
    const api = fakeApi([[defended]], { 7: [defended] });
    const { host } = await openScreen(api);

    const preview = rows(host)[0]!.querySelector(".mail-row__preview--attack");
    expect(spokenText(preview!)).toBe("Yard damage 63% Twigs 1,234 lost Goo 500 lost");
    expect(preview!.getAttribute("title")).toBe("Yard damage 63% · 1,234 Twigs lost · 500 Goo lost");
    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-pane__subject")?.textContent).toBe("Kai_Builds attacked your yard");
    const text = host.querySelector<HTMLElement>(".mail-message__text--attack");
    expect(spokenText(text!)).toBe("Yard damage 63% Twigs 1,234 lost Goo 500 lost");
    expect(text!.title).toBe("It was left 63% damaged. 1,234 Twigs and 500 Goo were looted.");
    // The housed monsters lost are not told (owner, 27 Oct).
    expect(text!.textContent).not.toContain("9");
  });

  describe("Add friend on an attack notice (friends WP11, #378)", () => {
    const attacked = message({
      threadid: 5,
      userid: 0,
      messagetype: "outpostattacked",
      subject: "Kai_Builds attacked your outpost at (3, 4)",
      message: "It was left 20% damaged.",
      updatetime: NOW - 30,
      byuserid: 3131,
    });
    const addFriend = () =>
      vi.fn((userid: number) => {
        const node = document.createElement("span");
        node.className = "add-friend";
        node.textContent = `Add ${userid}`;
        return node;
      });
    const openOne = async (overrides: Partial<MailboxScreenOptions>, item: MailMessage) => {
      const api = fakeApi([[item]], { [item.threadid]: [item] });
      const opened = await openScreen(api, overrides);
      click(rows(opened.host)[0]);
      await settle();
      return opened;
    };

    it("offers it for the player the notice names", async () => {
      const make = addFriend();
      const { host } = await openOne({ addFriend: make }, attacked);
      expect(make).toHaveBeenCalledWith(3131);
      expect(host.querySelector(".mail-message__friend .add-friend")?.textContent).toBe("Add 3131");
    });

    it("offers none on a notice naming no one, the game's other notices, or a player's message", async () => {
      const make = addFriend();
      const older = await openOne({ addFriend: make }, { ...attacked, byuserid: null });
      expect(older.host.querySelector(".add-friend")).toBeNull();
      const answered = await openOne({ addFriend: make }, { ...attacked, messagetype: "inviteaccepted", byuserid: null });
      expect(answered.host.querySelector(".add-friend")).toBeNull();
      const forged = await openOne({ addFriend: make }, message({ threadid: 6, userid: 77, message: "hi", byuserid: 3131 }));
      expect(forged.host.querySelector(".add-friend")).toBeNull();
      expect(make).not.toHaveBeenCalled();
    });
  });

  it("replies in a player's thread, on its subject, and shows the server's refusal", async () => {
    const thread = [message({ userid: 77, message: "hi" }), message({ userid: ME, targetid: 77, message: "hello" })];
    const api = fakeApi([[message()]], { 1: thread });
    const { host } = await openScreen(api);
    click(rows(host)[0]);
    await settle();

    expect([...host.querySelectorAll(".mail-message")].map((one) => one.className)).toEqual([
      "mail-message mail-message--theirs",
      "mail-message mail-message--mine",
    ]);
    const text = host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!;
    const send = host.querySelector<HTMLButtonElement>(".mail-writer__send")!;
    expect(send.disabled).toBe(true);
    type(text, "  How are you?  ");
    expect(host.querySelector(".mail-writer__counter")?.textContent).toBe("16 / 580");
    click(send);
    await settle();
    expect(api.sent).toEqual([{ threadid: 1, targetid: 77, subject: "Hello", message: "How are you?" }]);

    api.sendResult = { ok: false, reason: "Cannot send message to this user" };
    const again = host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!;
    type(again, "Still there?");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    const refusal = host.querySelector<HTMLElement>(".mail-writer__refusal")!;
    expect(refusal.hidden).toBe(false);
    expect(refusal.textContent).toBe("Cannot send message to this user");
    expect(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")?.value).toBe("Still there?");
  });

  it("writes a new message to a past contact, with the stand-in subject when none is given", async () => {
    const sent = message({ threadid: 5, userid: 88, subject: "(no subject)", message: "Hey" });
    const api = fakeApi([[message()], [message(), sent]], { 5: [sent] });
    api.sendResult = { ok: true, threadid: 5 };
    const { host } = await openScreen(api);

    click(host.querySelector(".mail-list__new"));
    await settle();
    const to = host.querySelector<HTMLSelectElement>(".mail-compose__to")!;
    expect([...to.options].map((option) => option.textContent)).toEqual(["Acorn", "Bramblefoot"]);
    to.value = "88";
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Hey");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();
    expect(api.sent).toEqual([{ threadid: 0, targetid: 88, subject: "(no subject)", message: "Hey" }]);
    expect(host.querySelector(".mail-pane__name")?.textContent).toBe("Acorn");
  });

  it("writes to the player the map named", async () => {
    const api = fakeApi([[message()]], {});
    const { screen, host } = await openScreen(api);
    await screen.openCompose({ userid: 123, name: "Thistle" });
    expect(host.querySelector(".mail-compose__fixed")?.textContent).toBe("To Thistle");
    expect(host.querySelector(".mail-compose__to")).toBeNull();
    type(host.querySelector<HTMLInputElement>(".mail-compose__subject")!, "Truce?");
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Shall we?");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    expect(api.sent[0]).toEqual({ threadid: 0, targetid: 123, subject: "Truce?", message: "Shall we?" });
  });

  // The owner's report (beta 4.1): a friend never written to was not on the list.
  it("writes a new message to a friend who has no thread yet", async () => {
    const api = fakeApi([[]], {}, {});
    api.sendResult = { ok: true, threadid: 9 };
    const friends = vi.fn(async () => [{ userid: 3119, name: "Dmtwo" }]);
    const { host } = await openScreen(api, { friends });

    click(host.querySelector(".mail-list__new"));
    await settle();
    const to = host.querySelector<HTMLSelectElement>(".mail-compose__to")!;
    expect([...to.options].map((option) => option.textContent)).toEqual(["Dmtwo"]);
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Hello friend");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    expect(api.sent).toEqual([{ threadid: 0, targetid: 3119, subject: "(no subject)", message: "Hello friend" }]);
  });

  it("offers friends and past contacts together, each once", async () => {
    const api = fakeApi([[message()]], {});
    const friends = async () => [
      { userid: 88, name: "Acorn" },
      { userid: 99, name: "Clover" },
    ];
    const { host } = await openScreen(api, { friends });

    click(host.querySelector(".mail-list__new"));
    await settle();
    const to = host.querySelector<HTMLSelectElement>(".mail-compose__to")!;
    expect([...to.options].map((option) => option.textContent)).toEqual(["Acorn", "Bramblefoot", "Clover"]);
  });

  it("still offers past contacts when the friends list cannot load", async () => {
    const api = fakeApi([[message()]], {});
    const { host } = await openScreen(api, { friends: () => Promise.reject(new Error("offline")) });

    expect(rows(host)).toHaveLength(1);
    click(host.querySelector(".mail-list__new"));
    await settle();
    const to = host.querySelector<HTMLSelectElement>(".mail-compose__to")!;
    expect([...to.options].map((option) => option.textContent)).toEqual(["Acorn", "Bramblefoot"]);
  });

  it("offers the friends once they arrive to a new message opened before them", async () => {
    const api = fakeApi([[]], {}, {});
    let arrive: (friends: { userid: number; name: string }[]) => void = () => undefined;
    const friends = () => new Promise<{ userid: number; name: string }[]>((resolve) => (arrive = resolve));
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const screen = new MailboxScreen({ api, myId: () => ME, now: () => NOW, friends }).mount(host);
    void screen.openCompose();
    await settle();
    expect(host.querySelector(".mail-compose__to")).toBeNull();

    arrive([{ userid: 3119, name: "Dmtwo" }]);
    await settle();
    const to = host.querySelector<HTMLSelectElement>(".mail-compose__to")!;
    expect([...to.options].map((option) => option.textContent)).toEqual(["Dmtwo"]);
  });

  it("says who to write to when there is no one yet", async () => {
    const api = fakeApi([[]], {}, {});
    const { host } = await openScreen(api);
    expect(host.querySelector(".mail-list__empty")?.textContent).toBe("No messages yet.");
    click(host.querySelector(".mail-list__new"));
    await settle();
    expect(host.querySelector(".mail-pane__empty")?.textContent).toContain("press Message");
  });

  it("blocks a player only on the second press", async () => {
    const api = fakeApi([[message()], []], { 1: [message()] });
    const { host } = await openScreen(api);
    click(rows(host)[0]);
    await settle();

    click(host.querySelector(".mail-block__ask"));
    expect(api.blocked).toEqual([]);
    expect(host.querySelector<HTMLElement>(".mail-block__confirm")?.hidden).toBe(false);
    click(host.querySelector(".mail-block__no"));
    expect(host.querySelector<HTMLElement>(".mail-block__confirm")?.hidden).toBe(true);

    click(host.querySelector(".mail-block__ask"));
    click(host.querySelector(".mail-block__yes"));
    await settle();
    expect(api.blocked).toEqual([1]);
    expect(host.querySelector(".mail-status")?.textContent).toBe("Bramblefoot is blocked.");
    expect(rows(host)).toHaveLength(0);
  });

  it("keeps a thread's Propose truce and Block player in a row of their own, apart from the name and subject", async () => {
    const api = fakeApi([[message(), notice]], { 1: [message()], 2: [notice] });
    const { host } = await openScreen(api);
    click(rows(host)[1]);
    await settle();

    const main = host.querySelector(".mail-pane__head > .mail-pane__main");
    const titles = main?.querySelector(":scope > .mail-pane__titles");
    const actions = main?.querySelector(":scope > .mail-pane__actions");
    expect(titles?.querySelector(".mail-pane__name")?.textContent).toBe("Bramblefoot");
    expect(titles?.querySelector<HTMLElement>(".mail-pane__name")?.title).toBe("Bramblefoot");
    expect(titles?.querySelector(".btn")).toBeNull();
    expect(actions?.querySelector(":scope > .mail-pane__truce")?.getAttribute("aria-label")).toBe("Propose truce");
    expect(actions?.querySelector(":scope > .mail-block .mail-block__ask")?.getAttribute("aria-label")).toBe("Block player");

    // A notice has neither button, and so no row for them.
    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-pane__main .mail-pane__titles")).not.toBeNull();
    expect(host.querySelector(".mail-pane__actions")).toBeNull();
  });

  it("shows the server's words when a block is refused (#323)", async () => {
    const api = fakeApi([[message()]], { 1: [message()] });
    const words = "You have reported a lot of threads. Please wait a while before reporting more.";
    api.block = vi.fn(async () => {
      throw new ApiError(words, { status: 429, body: { error: words, message: words, reason: "rateLimited" } });
    });
    const { host } = await openScreen(api);
    click(rows(host)[0]);
    await settle();

    click(host.querySelector(".mail-block__ask"));
    click(host.querySelector(".mail-block__yes"));
    await settle();
    expect(host.querySelector(".mail-status")?.textContent).toBe(words);
    expect(rows(host)).toHaveLength(1);
  });

  it("drops a note such as 'blocked' once another thread opens", async () => {
    const other = message({ threadid: 3, userid: 88 });
    const api = fakeApi([[message(), other], [other]], { 1: [message()], 3: [other] });
    const { host } = await openScreen(api);
    click(rows(host)[1]);
    await settle();
    click(host.querySelector(".mail-block__ask"));
    click(host.querySelector(".mail-block__yes"));
    await settle();
    const status = host.querySelector<HTMLElement>(".mail-status")!;
    expect(status.hidden).toBe(false);
    click(rows(host)[0]);
    await settle();
    expect(status.hidden).toBe(true);
  });

  it("says when the mail could not load, and tries again on request", async () => {
    const api = fakeApi([[message()]], {});
    (api.threads as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("offline"));
    const { host } = await openScreen(api);
    const status = host.querySelector<HTMLElement>(".mail-status")!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain("Could not load your mail");
    click(host.querySelector(".mail-status__retry"));
    await settle();
    expect(status.hidden).toBe(true);
    expect(rows(host)).toHaveLength(1);
  });

  it("closes on Escape, and says whether it had the focus", async () => {
    const onClose = vi.fn();
    const api = fakeApi([[message()]], {});
    const { screen } = await openScreen(api, { onClose });
    screen.element.querySelector<HTMLElement>(".mail-screen__close")!.focus();
    screen.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(screen.isOpen).toBe(false);
    expect(screen.element.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledWith(true);
  });
});

describe("truces in the mailbox (#203)", () => {
  const DAY = 86_400;
  const request = (overrides: Partial<MailMessage> = {}) =>
    message({ messagetype: "trucerequest", subject: "Truce Request from Bramblefoot", message: "Peace?", ...overrides });
  const listed = (trucestate: string, truceexpire: number | null) => request({ trucestate, truceexpire });
  const card = (host: HTMLElement) => host.querySelector<HTMLElement>(".mail-request");
  const stateOf = (host: HTMLElement) => card(host)?.querySelector(".mail-request__state")?.textContent;
  const actions = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(".mail-request__action")];
  const openFirst = async (host: HTMLElement) => {
    click(rows(host)[0]);
    await settle();
  };

  it("an incoming request: tagged in the list, a card with Accept and Reject, and no second proposal", async () => {
    const api = fakeApi([[listed("requested", NOW + 6 * DAY)]], { 1: [request()] });
    const { host } = await openScreen(api);

    expect(rows(host)[0]?.querySelector(".mail-row__truce")?.textContent).toBe("Truce requested");
    await openFirst(host);
    expect(stateOf(host)).toBe("Waiting");
    expect(card(host)?.textContent).toContain("7 days of peace.");
    expect(card(host)?.textContent).toMatch(/Answer by \d+ \w+\./);
    expect(actions(host).map((one) => one.textContent)).toEqual(["Accept", "Reject"]);
    expect(host.querySelector(".mail-message__label")).toBeNull();
    expect(host.querySelector(".mail-pane__truce")).toBeNull();
  });

  it("Accept sends the acceptance, tells the map, and the card then says the truce is on", async () => {
    const onTruceAccepted = vi.fn();
    const answer = message({ userid: ME, targetid: 77, messagetype: "truceaccept", message: "I accept your truce." });
    const api = fakeApi([[listed("requested", NOW + 6 * DAY)], [listed("accepted", NOW + 7 * DAY)]], {
      1: [request(), answer],
    });
    const { host } = await openScreen(api, { onTruceAccepted });
    await openFirst(host);

    click(actions(host)[0]);
    await settle();
    await settle();

    expect(api.sent).toEqual([
      {
        threadid: 1,
        targetid: 77,
        subject: "Truce Request from Bramblefoot",
        message: "I accept your truce.",
        type: "truceaccept",
      },
    ]);
    expect(onTruceAccepted).toHaveBeenCalledTimes(1);
    expect(stateOf(host)).toBe("Active");
    expect(card(host)?.classList.contains("mail-request--good")).toBe(true);
    expect(actions(host)).toHaveLength(0);
    expect(host.querySelector(".mail-status")?.textContent).toContain("You have a truce with Bramblefoot");
    expect(rows(host)[0]?.querySelector(".mail-row__truce")?.textContent).toBe("Truce active");
  });

  it("Reject sends what the reply box holds, and a refusal shows on the card with the buttons back", async () => {
    const api = fakeApi([[listed("requested", NOW + DAY)]], { 1: [request()] });
    api.sendResult = { ok: false, reason: "This truce request can no longer be answered." };
    const { host } = await openScreen(api);
    await openFirst(host);

    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Not today.");
    click(actions(host)[1]);
    await settle();

    expect(api.sent[0]).toMatchObject({ type: "trucereject", message: "Not today." });
    const refusal = host.querySelector<HTMLElement>(".mail-request__refusal")!;
    expect(refusal.hidden).toBe(false);
    expect(refusal.textContent).toBe("This truce request can no longer be answered.");
    expect(actions(host).every((one) => !one.disabled)).toBe(true);
  });

  it("the player's own request waits, with no buttons", async () => {
    const api = fakeApi([[listed("requested", NOW + 5 * DAY)]], { 1: [request({ userid: ME, targetid: 77 })] });
    const { host } = await openScreen(api);
    await openFirst(host);

    expect(card(host)?.textContent).toContain("Waiting for Bramblefoot to answer.");
    expect(actions(host)).toHaveLength(0);
  });

  it.each([
    ["requested", NOW - 60, "Lapsed", "so the request lapsed"],
    ["accepted", NOW - 60, "Ended", "The truce ended on"],
    ["rejected", null, "Rejected", "You rejected the truce."],
  ])("a %s truce that is over reads as %s, and a new one may be proposed", async (state, until, label, words) => {
    const api = fakeApi([[listed(state, until)]], { 1: [request()] });
    const { host } = await openScreen(api);
    await openFirst(host);

    expect(stateOf(host)).toBe(label);
    expect(card(host)?.textContent).toContain(words);
    expect(actions(host)).toHaveLength(0);
    expect(host.querySelector(".mail-pane__truce")).not.toBeNull();
  });

  it("after they reject the player's request, no new proposal for 2 days, and the card says when", async () => {
    const api = fakeApi([[listed("rejected", NOW + 2 * DAY)]], { 1: [request({ userid: ME, targetid: 77 })] });
    const { host } = await openScreen(api);
    await openFirst(host);

    expect(stateOf(host)).toBe("Rejected");
    expect(card(host)?.textContent).toContain("Bramblefoot rejected the truce. You can ask again in 2 days, on");
    expect(host.querySelector(".mail-pane__truce")).toBeNull();
  });

  it("proposes a truce in a thread, starting from Flash's words", async () => {
    const api = fakeApi([[message()]], { 1: [message()] });
    const { host } = await openScreen(api);
    await openFirst(host);

    click(host.querySelector(".mail-pane__truce"));
    expect(host.querySelector(".mail-pane__name")?.textContent).toBe("Propose a truce to Bramblefoot");
    const words = "Accept my truce and we can end all this needless bloodshed.";
    expect(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")?.value).toBe(words);
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();

    expect(api.sent).toEqual([{ threadid: 1, targetid: 77, subject: "Hello", message: words, type: "trucerequest" }]);
    expect(host.querySelector(".mail-status")?.textContent).toBe("Truce request sent to Bramblefoot.");
  });

  it("proposes a truce from the map on the yard's base, and shows a refusal under the box", async () => {
    const api = fakeApi([[message()]], {});
    api.sendResult = { ok: false, reason: "You already have a truce, or a truce request waiting, with this player." };
    const { screen, host } = await openScreen(api);
    await screen.openTruce({ userid: 77, name: "Bramblefoot", baseid: "2000245210" });

    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Let us be friends.");
    click(host.querySelector(".mail-writer__send"));
    await settle();

    expect(api.proposed).toEqual([{ baseid: "2000245210", message: "Let us be friends." }]);
    expect(api.sent).toEqual([]);
    expect(host.querySelector(".mail-writer__refusal")?.textContent).toContain("already have a truce");
    expect(host.querySelector(".mail-truce__cancel")).toBeNull();
  });
});

describe("invitations to move in the mailbox (#205)", () => {
  const DAY = 86_400;
  const invitation = (overrides: Partial<MailMessage> = {}) =>
    message({
      messagetype: "migraterequest",
      subject: "Let's Join Forces",
      message: "Move your main yard next to mine and we can work together to dominate the world map!",
      coords: [241, 208],
      baseid: "2000241208",
      migratestate: "requested",
      migrateexpire: NOW + 6 * DAY,
      hostpayment: "resources",
      moveprice: 15_300_000,
      ...overrides,
    });
  const card = (host: HTMLElement) => host.querySelector<HTMLElement>(".mail-request");
  const stateOf = (host: HTMLElement) => card(host)?.querySelector(".mail-request__state")?.textContent;
  const actions = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(".mail-request__action")];
  const labels = (host: HTMLElement) => actions(host).map((one) => one.textContent);
  const openFirst = async (host: HTMLElement) => {
    click(rows(host)[0]);
    await settle();
  };

  it("the one invited: tagged in the list, a card with Accept, Decline and View on map", async () => {
    const onShowOnMap = vi.fn();
    const api = fakeApi([[invitation()]], { 1: [invitation()] });
    const { host } = await openScreen(api, { onShowOnMap });

    expect(rows(host)[0]?.querySelector(".mail-row__truce")?.textContent).toBe("Move invitation");
    await openFirst(host);
    expect(stateOf(host)).toBe("Waiting");
    expect(card(host)?.textContent).toContain("for 15,300,000 of each resource (15M + 1% for each of your 2 outposts)");
    expect(labels(host)).toEqual(["Accept", "Decline", "View on map"]);
    expect(host.querySelector(".mail-message__label")).toBeNull();

    click(actions(host)[2]);
    await settle();
    expect(onShowOnMap).toHaveBeenCalledWith({ col: 241, row: 208 });
  });

  it("Accept shows the price; paying moves the yard, tells the map, and the card says it is done", async () => {
    const onInviteAccepted = vi.fn();
    const byThread = { 1: [invitation()] };
    const api = fakeApi([[invitation()], [invitation({ migratestate: "accepted" })]], byThread);
    const { host } = await openScreen(api, { onInviteAccepted });
    await openFirst(host);
    byThread[1] = [invitation({ migratestate: "accepted" })];

    click(actions(host)[0]);
    await settle();
    expect(stateOf(host)).toBe("Your price");
    expect(card(host)?.textContent).toContain("for 15,300,000 of each resource");
    expect(labels(host)).toEqual(["Pay and move", "Back"]);
    expect(api.answered).toEqual([]);

    click(actions(host)[0]);
    await settle();
    await settle();

    expect(api.answered).toEqual([{ threadid: 1, price: 15_300_000 }]);
    expect(onInviteAccepted).toHaveBeenCalledWith([241, 208]);
    expect(stateOf(host)).toBe("Accepted");
    expect(actions(host)).toHaveLength(0);
    expect(host.querySelector(".mail-status")?.textContent).toBe("Your main yard has moved to (241, 208).");
  });

  it("a refusal shows on the price choice, which stays to be tried again; Back returns to the invitation", async () => {
    const api = fakeApi([[invitation()]], { 1: [invitation()] });
    api.answerResult = { ok: false, reason: "You must first leave your Alliance to accept this invitation." };
    const { host } = await openScreen(api);
    await openFirst(host);

    click(actions(host)[0]);
    await settle();
    click(actions(host)[0]);
    await settle();

    expect(api.answered).toEqual([{ threadid: 1, price: 15_300_000 }]);
    expect(host.querySelector(".mail-request__refusal")?.textContent).toBe(
      "You must first leave your Alliance to accept this invitation.",
    );
    expect(actions(host).every((one) => !one.disabled)).toBe(true);

    click(actions(host)[1]);
    await settle();
    expect(labels(host)).toEqual(["Accept", "Decline"]);
  });

  it("a price that went up meanwhile: the choice shows the new one, which is paid next", async () => {
    const api = fakeApi([[invitation()]], { 1: [invitation()] });
    api.answerResult = { ok: false, reason: "Your share is now 15,450,000 of each resource.", price: 15_450_000 };
    const { host } = await openScreen(api);
    await openFirst(host);
    click(actions(host)[0]);
    await settle();
    click(actions(host)[0]);
    await settle();

    expect(stateOf(host)).toBe("New price");
    expect(card(host)?.textContent).toContain("Your share is now 15,450,000");
    expect(card(host)?.textContent).toContain("for 15,450,000 of each resource");
    expect(labels(host)).toEqual(["Pay and move", "Back"]);
    click(actions(host)[0]);
    await settle();
    expect(api.answered).toEqual([
      { threadid: 1, price: 15_300_000 },
      { threadid: 1, price: 15_450_000 },
    ]);
  });

  it("Decline declines, and the card then says so", async () => {
    const byThread = { 1: [invitation()] };
    const api = fakeApi([[invitation()], [invitation({ migratestate: "rejected" })]], byThread);
    const { host } = await openScreen(api);
    await openFirst(host);
    byThread[1] = [invitation({ migratestate: "rejected" })];

    click(actions(host)[1]);
    await settle();
    await settle();

    expect(api.answered).toEqual([{ threadid: 1, price: "declined" }]);
    expect(stateOf(host)).toBe("Declined");
    expect(host.querySelector(".mail-status")?.textContent).toBe("You declined Bramblefoot's invitation.");
  });

  it("the one who invited: Withdraw, with Flash's words unless the box holds some", async () => {
    const onInviteChanged = vi.fn();
    // The list names the other party; the thread, the sender.
    const mine = invitation({ userid: ME, targetid: 77 });
    const api = fakeApi([[invitation()]], { 1: [mine] });
    const { host } = await openScreen(api, { onInviteChanged });
    await openFirst(host);

    expect(card(host)?.textContent).toContain("Waiting for Bramblefoot to answer.");
    expect(labels(host)).toEqual(["Withdraw"]);
    click(actions(host)[0]);
    await settle();
    await settle();

    expect(api.sent).toEqual([
      { threadid: 1, targetid: 77, subject: "Let's Join Forces", message: "Never mind.", type: "migraterevoke" },
    ]);
    expect(onInviteChanged).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["revoked", "Withdrawn"],
    ["expired", "Lapsed"],
    ["void", "Void"],
  ])("a %s invitation reads %s, with no buttons", async (migratestate, label) => {
    const api = fakeApi([[invitation({ migratestate })]], { 1: [invitation({ migratestate })] });
    const { host } = await openScreen(api);
    await openFirst(host);

    expect(stateOf(host)).toBe(label);
    expect(actions(host)).toHaveLength(0);
  });

  it("invites from the player's own outpost: a past contact, the box ticked, then sent on that outpost", async () => {
    const onInviteChanged = vi.fn();
    const api = fakeApi([[message()]], {});
    api.sendResult = { ok: true, threadid: 9 };
    const { screen, host } = await openScreen(api, { onInviteChanged });
    await screen.openInvite({
      to: null,
      outposts: [{ baseid: "2000241208", cell: { col: 241, row: 208 } }],
      share: 15_300_000,
    });

    expect(host.querySelector(".mail-compose__fixed")?.textContent).toBe("Onto your outpost at (241, 208)");
    expect(host.querySelector(".mail-invite__share")?.textContent).toBe(
      "You pay 15,300,000 of each resource (15M + 1% for each of your 2 outposts)",
    );
    expect(host.querySelector(".mail-compose")?.textContent).not.toContain("Shiny");
    const words = "Move your main yard next to mine and we can work together to dominate the world map!";
    expect(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")?.value).toBe(words);
    host.querySelector<HTMLSelectElement>(".mail-compose__to")!.value = "88";

    click(host.querySelector(".mail-writer__send"));
    await settle();
    expect(api.sent).toEqual([]);
    expect(host.querySelector(".mail-writer__refusal")?.textContent).toContain("Tick the box first");

    click(host.querySelector(".mail-invite__confirm"));
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();

    expect(api.sent).toEqual([
      {
        threadid: 0,
        targetid: 88,
        subject: "Let's Join Forces",
        message: words,
        type: "migraterequest",
        baseid: "2000241208",
        hostprice: 15_300_000,
      },
    ]);
    expect(onInviteChanged).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".mail-status")?.textContent).toBe("Invitation sent to Acorn.");
  });

  it("invites the player the map named onto the outpost picked, and shows the server's refusal", async () => {
    const api = fakeApi([[message()]], {});
    api.sendResult = { ok: false, reason: "They are in another world, so they cannot move to your outpost." };
    const { screen, host } = await openScreen(api);
    await screen.openInvite({
      to: { userid: 77, name: "Bramblefoot" },
      outposts: [
        { baseid: "2000241208", cell: { col: 241, row: 208 } },
        { baseid: "2000242208", cell: { col: 242, row: 208 } },
      ],
      share: 15_300_000,
    });

    expect(host.querySelector(".mail-pane__name")?.textContent).toBe("Invite Bramblefoot to move");
    host.querySelector<HTMLSelectElement>(".mail-invite__outpost")!.value = "2000242208";
    click(host.querySelector(".mail-invite__confirm"));
    click(host.querySelector(".mail-writer__send"));
    await settle();

    expect(api.sent[0]).toMatchObject({ targetid: 77, baseid: "2000242208", type: "migraterequest" });
    expect(host.querySelector(".mail-writer__refusal")?.textContent).toBe(
      "They are in another world, so they cannot move to your outpost.",
    );
  });
});

describe("an invitation whose price went up while its form was open (Beta 13)", () => {
  it("shows the new share and sends that next", async () => {
    const api = fakeApi([[message()]], {});
    api.sendResult = { ok: false, reason: "Your share is now 15,450,000 of each resource.", price: 15_450_000 };
    const { screen, host } = await openScreen(api);
    await screen.openInvite({
      to: { userid: 77, name: "Bramblefoot" },
      outposts: [{ baseid: "2000241208", cell: { col: 241, row: 208 } }],
      share: 15_300_000,
    });
    click(host.querySelector(".mail-invite__confirm"));
    click(host.querySelector(".mail-writer__send"));
    await settle();
    expect(host.querySelector(".mail-writer__refusal")?.textContent).toContain("15,450,000");
    expect(host.querySelector(".mail-invite__share")?.textContent).toContain("You pay 15,450,000 of each resource");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    expect(api.sent.map((one) => one.hostprice)).toEqual([15_300_000, 15_450_000]);
  });
});

describe("mail from the game team (dashboard replies and Shiny gifts)", () => {
  const reply = message({
    threadid: 5,
    userid: -1,
    messagetype: "team",
    subject: "About your bug report",
    message: "Thanks! Which screen was it on?",
    unread: 1,
    updatetime: NOW - 30,
  });
  const gift = message({
    threadid: 6,
    userid: -1,
    messagetype: "teamnotice",
    subject: "A gift of 250 Shiny",
    message: "We have added 250 Shiny to your account.\nWhy: Thanks for the report\nThank you for playing!",
    unread: 1,
    updatetime: NOW - 20,
  });

  it("names the team, offers no truce or Block, and answers a report's thread in it", async () => {
    const api = fakeApi([[reply]], { 5: [reply] }, {});
    const { host } = await openScreen(api);

    expect(rows(host)[0]?.textContent).toContain("The game team");
    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-pane__name")?.textContent).toBe("The game team");
    expect(host.querySelector(".mail-block")).toBeNull();
    expect(host.querySelector(".mail-pane__truce")).toBeNull();

    type(host.querySelector<HTMLTextAreaElement>(".mail-writer textarea")!, "The map room");
    click(host.querySelector(".mail-writer button[type=submit], .mail-writer__send"));
    await settle();
    expect(api.sent[0]).toMatchObject({ threadid: 5, targetid: -1, subject: "About your bug report", message: "The map room" });
  });

  it("a Shiny gift on its own reads as a message that cannot be answered", async () => {
    const api = fakeApi([[gift]], { 6: [gift] }, {});
    const { host } = await openScreen(api);

    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-writer")).toBeNull();
    expect(host.querySelector(".mail-block")).toBeNull();
    expect(host.querySelector(".mail-pane__note")?.textContent).toBe("A message from the game team. It cannot be answered.");
    expect(host.querySelector(".mail-message__text")?.textContent).toContain("Why: Thanks for the report");
  });
});

describe("moderators in the mailbox (owner, beta 7)", () => {
  const modStatus = (mod: boolean) => vi.fn(async () => ({ unread: 0, latest: null, mod }));

  it("shows the Mod badge on a moderator's thread, in the list and the thread", async () => {
    const api = fakeApi([[message({ threadid: 4, userid: 30 })]], { 4: [message({ threadid: 4, userid: 30 })] }, {
      "30": { first_name: "Alpha", mod: 1 },
    });
    const { host } = await openScreen(api);
    expect(rows(host)[0]?.querySelector(".mail-row__name .mail-mod")?.textContent).toBe("Mod");
    expect(rows(host)[0]?.querySelector(".mail-row__name")?.textContent).toBe("ModAlpha");
    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-pane__name .mail-mod")).not.toBeNull();
    expect(host.querySelector(".mail-pane__name")?.getAttribute("title")).toBe("Moderator Alpha");
  });

  it("shows the GM badge, never the Mod one, on an admin's thread, in the list and the thread (owner, 8 Nov)", async () => {
    const api = fakeApi([[message({ threadid: 4, userid: 30 })]], { 4: [message({ threadid: 4, userid: 30 })] }, {
      "30": { first_name: "Owner", gm: 1, mod: 1 },
    });
    const { host } = await openScreen(api);
    expect(rows(host)[0]?.querySelector(".mail-row__name .mail-gm")?.textContent).toBe("GM");
    expect(rows(host)[0]?.querySelector(".mail-row__name")?.textContent).toBe("GMOwner");
    expect(rows(host)[0]?.getAttribute("aria-label")).toContain("Game team Owner:");
    expect(host.querySelector(".mail-mod")).toBeNull();
    click(rows(host)[0]);
    await settle();
    expect(host.querySelector(".mail-pane__name .mail-gm")).not.toBeNull();
    expect(host.querySelector(".mail-pane__name .mail-mod")).toBeNull();
    expect(host.querySelector(".mail-pane__name")?.getAttribute("title")).toBe("The game team: Owner");
  });

  it("gives no badge to a player who is not one", async () => {
    const { host } = await openScreen(fakeApi([[message()]], {}));
    expect(host.querySelector(".mail-mod")).toBeNull();
    expect(host.querySelector(".mail-gm")).toBeNull();
  });

  it("shows the game team its GM badge, not Mod, in its own New message box", async () => {
    const api = fakeApi([[message()]], {});
    api.status = vi.fn(async () => ({ unread: 0, latest: null, mod: true, gm: true }));
    const { host } = await openScreen(api);
    click(host.querySelector(".mail-list__new"));
    await settle();
    expect(host.querySelector(".mail-compose__caption .mail-gm")).not.toBeNull();
    expect(host.querySelector(".mail-compose__caption .mail-mod")).toBeNull();
  });

  it("lets a moderator write to any player: a typed name is looked up on the server", async () => {
    const api = fakeApi([[message()]], {});
    api.status = modStatus(true);
    api.findPlayer = vi.fn(async () => ({ ok: true as const, userid: 2503, name: "yardtester" }));
    api.sendResult = { ok: true, threadid: 6 };
    const { host } = await openScreen(api);
    click(host.querySelector(".mail-list__new"));
    await settle();
    const to = host.querySelector<HTMLInputElement>("input.mail-compose__any")!;
    expect(to).not.toBeNull();
    expect(host.querySelector(".mail-compose__caption .mail-mod")).not.toBeNull();
    to.value = "yardtester";
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Please stop");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();
    expect(api.findPlayer).toHaveBeenCalledWith("yardtester");
    expect(api.sent[0]).toMatchObject({ threadid: 0, targetid: 2503, message: "Please stop" });
  });

  it("takes a past contact's name as it is, without asking the server", async () => {
    const api = fakeApi([[message()]], {});
    api.status = modStatus(true);
    api.findPlayer = vi.fn();
    const { host } = await openScreen(api);
    click(host.querySelector(".mail-list__new"));
    await settle();
    host.querySelector<HTMLInputElement>("input.mail-compose__any")!.value = "bramblefoot";
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Hi");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();
    expect(api.findPlayer).not.toHaveBeenCalled();
    expect(api.sent[0]).toMatchObject({ targetid: 77 });
  });

  it("shows the server's refusal when no player matches, and sends nothing", async () => {
    const api = fakeApi([[message()]], {});
    api.status = modStatus(true);
    api.findPlayer = vi.fn(async () => ({ ok: false as const, reason: "No player has that name or number." }));
    const { host } = await openScreen(api);
    click(host.querySelector(".mail-list__new"));
    await settle();
    host.querySelector<HTMLInputElement>("input.mail-compose__any")!.value = "nobody";
    type(host.querySelector<HTMLTextAreaElement>(".mail-writer__text")!, "Hi");
    click(host.querySelector(".mail-writer__send"));
    await settle();
    await settle();
    expect(api.sent).toEqual([]);
    const refusal = host.querySelector<HTMLElement>(".mail-writer__refusal")!;
    expect(refusal.hidden).toBe(false);
    expect(refusal.textContent).toBe("No player has that name or number.");
  });

  it("keeps the contacts list for a player who is not a moderator", async () => {
    const api = fakeApi([[message()]], {});
    api.status = modStatus(false);
    const { host } = await openScreen(api);
    click(host.querySelector(".mail-list__new"));
    await settle();
    expect(host.querySelector("input.mail-compose__any")).toBeNull();
    expect(host.querySelector("select.mail-compose__to")).not.toBeNull();
  });
});

describe("alliance invites in the mailbox (beta 7)", () => {
  const invitation = (state: "pending" | "accepted" | "declined" | "closed", overrides: Partial<MailMessage> = {}) =>
    message({
      messagetype: "allianceinvite",
      subject: "Alliance invite",
      message: "Join Goo Lords!",
      allianceinviteid: 31,
      allianceinvite: { state, alliance_id: 4, alliance_name: "Goo Lords", alliance_image: 9 },
      ...overrides,
    });
  const card = (host: HTMLElement) => host.querySelector<HTMLElement>(".mail-request--alliance");
  const actions = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(".mail-request__action")];
  const openFirst = async (host: HTMLElement) => {
    click(rows(host)[0]);
    await settle();
  };

  it("shows the alliance's shield and name with Accept and Decline while it waits", async () => {
    const api = fakeApi([[invitation("pending")]], { 1: [invitation("pending")] });
    const { host } = await openScreen(api, { allianceApi: { answerInvite: vi.fn() } });
    await openFirst(host);
    expect(card(host)?.querySelector(".mail-request__title")?.textContent).toBe("Alliance invite");
    expect(card(host)?.textContent).toContain("Bramblefoot invites you to Goo Lords.");
    expect(card(host)?.querySelector<HTMLImageElement>(".mail-request__shield")?.src).toContain("/assets/alliances/9_medium.png");
    expect(actions(host).map((one) => one.textContent)).toEqual(["Accept", "Decline"]);
    expect(host.querySelector(".mail-message__label")).toBeNull();
  });

  it("Accept joins through the alliance route, tells the scene, and the card says it is done", async () => {
    const byThread = { 1: [invitation("pending")] };
    const api = fakeApi([[invitation("pending")]], byThread);
    const answerInvite = vi.fn(async () => {
      byThread[1] = [invitation("accepted")];
      return { ok: true as const };
    });
    const onAllianceJoined = vi.fn();
    const { host } = await openScreen(api, { allianceApi: { answerInvite }, onAllianceJoined });
    await openFirst(host);
    click(actions(host)[0]);
    await settle();
    await settle();
    expect(answerInvite).toHaveBeenCalledWith(31, true);
    expect(onAllianceJoined).toHaveBeenCalledOnce();
    expect(card(host)?.querySelector(".mail-request__state")?.textContent).toBe("Accepted");
    expect(actions(host)).toHaveLength(0);
  });

  it("Decline sends no join, and a refusal shows on the card", async () => {
    const api = fakeApi([[invitation("pending")]], { 1: [invitation("pending")] });
    const answerInvite = vi.fn(async () => ({
      ok: false as const,
      reason: "allianceFull",
      message: "That alliance is full.",
      availableAt: null,
    }));
    const onAllianceJoined = vi.fn();
    const { host } = await openScreen(api, { allianceApi: { answerInvite }, onAllianceJoined });
    await openFirst(host);
    click(actions(host)[1]);
    await settle();
    expect(answerInvite).toHaveBeenCalledWith(31, false);
    expect(onAllianceJoined).not.toHaveBeenCalled();
    expect(card(host)?.querySelector(".mail-request__refusal")?.textContent).toBe("That alliance is full.");
  });

  it("an answered or closed invite says so in words, with no buttons", async () => {
    for (const [state, words] of [
      ["declined", "Declined"],
      ["closed", "Closed"],
    ] as const) {
      const api = fakeApi([[invitation(state)]], { 1: [invitation(state)] });
      const { host } = await openScreen(api);
      await openFirst(host);
      expect(card(host)?.querySelector(".mail-request__state")?.textContent).toBe(words);
      expect(actions(host)).toHaveLength(0);
    }
  });

  it("says the invite once: the card's words, not the message text as well", async () => {
    const api = fakeApi([[invitation("pending")]], { 1: [invitation("pending")] });
    const { host } = await openScreen(api, { allianceApi: { answerInvite: vi.fn() } });
    await openFirst(host);
    const bubble = host.querySelector<HTMLElement>(".mail-message--alliance");
    expect(bubble?.querySelector(".mail-message__text")).toBeNull();
    expect(bubble?.textContent).not.toContain("Join Goo Lords!");
    expect(bubble?.textContent?.match(/invites you to Goo Lords/g)).toHaveLength(1);
  });

  it("offers no Propose truce in an invite thread, while a player thread keeps it", async () => {
    const api = fakeApi([[invitation("pending"), message({ threadid: 2 })]], { 1: [invitation("pending")], 2: [message({ threadid: 2 })] });
    const { host } = await openScreen(api, { allianceApi: { answerInvite: vi.fn() } });
    const open = async (threadid: number) => {
      click(host.querySelector(`.mail-row[data-thread='${threadid}']`));
      await settle();
    };
    await open(1);
    expect(host.querySelector(".mail-pane__truce")).toBeNull();
    expect(host.querySelector(".mail-block__ask")).not.toBeNull();
    await open(2);
    expect(host.querySelector(".mail-pane__truce")?.getAttribute("aria-label")).toBe("Propose truce");
  });

  it("brings Accept / Decline into sight when the thread opens, even under later replies", async () => {
    const scrolled: Element[] = [];
    const scroll = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    Object.defineProperty(Element.prototype, "scrollIntoView", { value: scroll, configurable: true, writable: true });
    try {
      const thread = [invitation("pending"), message({ message: "hi", updatetime: NOW - 300 }), message({ message: "there", updatetime: NOW - 200 })];
      const api = fakeApi([[invitation("pending")]], { 1: thread });
      const { host } = await openScreen(api, { allianceApi: { answerInvite: vi.fn() } });
      await openFirst(host);
      expect(scrolled.at(-1)).toBe(host.querySelector(".mail-request--alliance .mail-request__actions"));
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("the inviter sees it waiting, with no buttons", async () => {
    const mine = invitation("pending", { userid: ME, targetid: 77 });
    // In the list the row names the other party; in the thread the message is the player's own.
    const api = fakeApi([[invitation("pending")]], { 1: [mine] });
    const { host } = await openScreen(api);
    await openFirst(host);
    expect(card(host)?.querySelector(".mail-request__state")?.textContent).toBe("Waiting");
    expect(card(host)?.textContent).toContain("You invited Bramblefoot to Goo Lords.");
    expect(actions(host)).toHaveLength(0);
  });
});
