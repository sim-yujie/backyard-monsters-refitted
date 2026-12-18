// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import { fixtureApi, fixtureFriend, fixtureList } from "@/game/friends/friendsFixture";
import { FriendsStore } from "@/game/friends/friendsStore";
import { FRIENDS_TEXT, FriendsTab, friendMatches, friendOrder } from "./FriendsTab";

/** The Friends tab (issue #370): the list, Remove, and the later packages' hooks. */

const refused = (reason: string): ApiError =>
  new ApiError("refused", { status: 409, details: { message: "refused", status: 409, data: { reason } } });

const setup = (options: { list?: Parameters<typeof fixtureApi>[0]; hooks?: boolean } = {}) => {
  const { api, calls } = fixtureApi({
    list: fixtureList(
      [
        fixtureFriend(1, { username: "Ann", level: 3, online: "month" }),
        fixtureFriend(2, { username: "Bob", level: 9, online: "online" }),
        fixtureFriend(3, { username: "Cat", level: 12, online: null }),
      ],
      { max: 100 },
    ),
    ...options.list,
  });
  const store = new FriendsStore({ api });
  const onFind = vi.fn();
  const onVisit = vi.fn();
  const onGift = vi.fn();
  const tab = new FriendsTab({ api, store, onFind, ...(options.hooks && { onVisit, onGift }) });
  document.body.append(tab.element);
  return { tab, store, calls, onFind, onVisit, onGift };
};

const names = (root: HTMLElement): string[] =>
  [...root.querySelectorAll(".friends-row__name")].map((node) => node.textContent ?? "");

const buttonIn = (row: Element | null | undefined, label: string): HTMLButtonElement => {
  const found = [...(row?.querySelectorAll("button") ?? [])].find((node) => node.textContent === label);
  if (!found) throw new Error(`no ${label} button`);
  return found;
};

/** Opens a row's More, where Remove and Block wait. */
const openMore = (tab: FriendsTab, userid: number): Element | null => {
  tab.element.querySelector<HTMLButtonElement>(`[data-userid="${userid}"] .friends-row__more`)?.click();
  return tab.element.querySelector(`[data-userid="${userid}"]`);
};

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.replaceChildren();
});

describe("FriendsTab", () => {
  it("shows the count and the friends, online first then highest level", async () => {
    const { tab } = setup();
    await tab.show();
    expect(tab.element.querySelector(".friends-summary")?.textContent).toBe("3 of 100 friends");
    expect(names(tab.element)).toEqual(["Bob", "Ann", "Cat"]);
    const bob = tab.element.querySelector('[data-userid="2"]');
    expect(bob?.textContent).toContain("Level 9");
    // Last seen (beta 9) on the level line: the dot and "Online", the full words as the title.
    expect(bob?.querySelector(".friends-row__meta .seen--online .online-dot")).not.toBeNull();
    expect(bob?.querySelector(".friends-row__meta .seen--online")?.getAttribute("title")).toBe("Online now");
    // A friend who hides it shows no mark at all.
    expect(tab.element.querySelector('[data-userid="3"] .seen')).toBeNull();
  });

  it("orders by online, then level, then name", () => {
    const a = fixtureFriend(1, { username: "A", level: 2, online: "week" });
    const b = fixtureFriend(2, { username: "B", level: 8, online: "week" });
    const c = fixtureFriend(3, { username: "C", level: 1, online: "today" });
    expect([a, b, c].sort(friendOrder).map((one) => one.username)).toEqual(["C", "B", "A"]);
  });

  it("offers Find when there are no friends yet", async () => {
    const { tab, onFind } = setup({ list: { list: fixtureList([]) } });
    await tab.show();
    expect(tab.element.textContent).toContain(FRIENDS_TEXT.empty);
    buttonIn(tab.element, FRIENDS_TEXT.find).click();
    expect(onFind).toHaveBeenCalled();
  });

  it("says when the list could not load", async () => {
    const { tab } = setup({ list: { list: new Error("down") } });
    await tab.show();
    expect(tab.statusText).toBe(FRIENDS_TEXT.loadFailed);
  });

  it("asks before removing, then removes at once", async () => {
    const { tab, store, calls } = setup();
    await tab.show();
    expect(tab.element.querySelector('[data-userid="1"]')?.textContent).not.toContain(FRIENDS_TEXT.remove);
    buttonIn(openMore(tab, 1), FRIENDS_TEXT.remove).click();
    const confirm = tab.element.querySelector('[data-userid="1"]');
    expect(confirm?.textContent).toContain(FRIENDS_TEXT.removeConfirm("Ann"));
    buttonIn(confirm, FRIENDS_TEXT.cancel).click();
    expect(tab.element.querySelector('[data-userid="1"]')?.textContent).not.toContain("Remove Ann");

    buttonIn(openMore(tab, 1), FRIENDS_TEXT.remove).click();
    buttonIn(tab.element.querySelector('[data-userid="1"]'), FRIENDS_TEXT.removeYes).click();
    await settle();
    expect(calls).toContainEqual(["remove", 1]);
    expect(store.isFriend(1)).toBe(false);
    expect(names(tab.element)).toEqual(["Bob", "Cat"]);
    expect(tab.statusText).toBe(FRIENDS_TEXT.removed("Ann"));
  });

  it("says why a removal was refused, and keeps the row", async () => {
    const { tab, store } = setup({ list: { remove: refused("notFriends") } });
    await tab.show();
    buttonIn(openMore(tab, 2), FRIENDS_TEXT.remove).click();
    buttonIn(tab.element.querySelector('[data-userid="2"]'), FRIENDS_TEXT.removeYes).click();
    await settle();
    expect(tab.statusText).toBe("You are not friends with this player any more.");
    expect(store.isFriend(2)).toBe(true);
  });

  it("shows Visit, Send gift and Block only when their packages hand them in", async () => {
    const bare = setup();
    await bare.tab.show();
    expect(bare.tab.element.textContent).not.toContain(FRIENDS_TEXT.visit);
    bare.tab.destroy();

    const { tab, onVisit, onGift, calls } = setup({
      hooks: true,
      list: { list: fixtureList([fixtureFriend(4, { username: "Dee", giftSentToday: true }), fixtureFriend(5)]) },
    });
    await tab.show();
    const dee = tab.element.querySelector('[data-userid="4"]');
    buttonIn(dee, FRIENDS_TEXT.visit).click();
    expect(onVisit).toHaveBeenCalledWith(expect.objectContaining({ userid: 4 }));
    expect(buttonIn(dee, FRIENDS_TEXT.giftSent).disabled).toBe(true);
    buttonIn(tab.element.querySelector('[data-userid="5"]'), FRIENDS_TEXT.gift).click();
    expect(onGift).toHaveBeenCalledWith(expect.objectContaining({ userid: 5 }));
    // Block waits behind More, asks first, then blocks through the friends API.
    expect(dee?.textContent).not.toContain(FRIENDS_TEXT.block);
    const opened = openMore(tab, 4);
    buttonIn(opened, FRIENDS_TEXT.block).click();
    expect(calls.some((call) => call[0] === "block")).toBe(false);
    opened?.querySelector<HTMLButtonElement>(".block-button__yes")?.click();
    expect(calls).toContainEqual(["block", 4]);
  });

  // The owner's report (beta 4.1): no way to write to a friend from the list.
  it("shows Message when the opener hands it in, and hands the friend over", async () => {
    const bare = setup();
    await bare.tab.show();
    expect(bare.tab.element.textContent).not.toContain(FRIENDS_TEXT.message);
    bare.tab.destroy();

    const { api, store } = (() => {
      const made = fixtureApi({ list: fixtureList([fixtureFriend(6, { username: "Eve" })]) });
      return { api: made.api, store: new FriendsStore({ api: made.api }) };
    })();
    const onMessage = vi.fn();
    const tab = new FriendsTab({ api, store, onFind: vi.fn(), onMessage });
    document.body.append(tab.element);
    await tab.show();
    const eve = tab.element.querySelector('[data-userid="6"]');
    buttonIn(eve, FRIENDS_TEXT.message).click();
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ userid: 6, username: "Eve" }));
  });

  it("wears the bar's wrench and gift marks", async () => {
    const { tab } = setup({
      list: {
        list: fixtureList([
          fixtureFriend(6, { help: { speedup: true, repair: false }, giftSentToday: true }),
          fixtureFriend(7, { help: { speedup: false, repair: false } }),
        ]),
      },
    });
    await tab.show();
    const six = tab.element.querySelector('[data-userid="6"]');
    expect(six?.querySelector(".friends-row__badge--wrench")).not.toBeNull();
    expect(six?.querySelector(".friends-row__badge--gift")).toBeNull();
    const seven = tab.element.querySelector('[data-userid="7"]');
    expect(seven?.querySelector(".friends-row__badge--wrench")).toBeNull();
    expect(seven?.querySelector(".friends-row__badge--gift")).not.toBeNull();
  });

  it("narrows the list by part of a name and by the pressed filters", async () => {
    const { tab } = setup({
      list: {
        list: fixtureList([
          fixtureFriend(1, { username: "Annie", online: "online", help: { speedup: true, repair: false } }),
          fixtureFriend(2, { username: "Bob", online: "online", giftSentToday: true }),
          fixtureFriend(3, { username: "Joanna", online: "month" }),
        ]),
      },
    });
    await tab.show();
    const search = tab.element.querySelector<HTMLInputElement>(".friends-tools__input")!;
    const chip = (id: string) => tab.element.querySelector<HTMLButtonElement>(`[data-filter="${id}"]`)!;
    expect(chip("help").textContent).toBe("Can use help (1)");
    expect(chip("online").textContent).toBe("Online (2)");
    expect(chip("gift").textContent).toBe("Gift not sent (2)");

    search.value = "ANN";
    search.dispatchEvent(new Event("input"));
    expect(names(tab.element)).toEqual(["Annie", "Joanna"]);
    expect(tab.element.querySelector(".friends-section__title")?.textContent).toBe("2 shown");

    chip("online").click();
    expect(chip("online").getAttribute("aria-pressed")).toBe("true");
    expect(names(tab.element)).toEqual(["Annie"]);

    search.value = "";
    search.dispatchEvent(new Event("input"));
    chip("gift").click();
    expect(names(tab.element)).toEqual(["Annie"]);

    chip("help").click();
    chip("online").click();
    expect(names(tab.element)).toEqual(["Annie"]);
    search.value = "zzz";
    search.dispatchEvent(new Event("input"));
    expect(tab.element.textContent).toContain(FRIENDS_TEXT.noMatch);
    buttonIn(tab.element, FRIENDS_TEXT.clear).click();
    expect(search.value).toBe("");
    expect(names(tab.element)).toEqual(["Annie", "Bob", "Joanna"]);
    expect(tab.element.querySelector(".friends-section__title")?.textContent).toBe("Your friends");
  });

  it("keeps the search and filter buttons over the list, which alone scrolls (owner, 6 Nov 2026)", async () => {
    const { tab } = setup({ list: { list: fixtureList([fixtureFriend(1, { username: "Annie" })]) } });
    await tab.show();
    const tools = tab.element.querySelector<HTMLElement>(".friends-tools")!;
    const list = tab.element.querySelector<HTMLElement>(".friends-tab__body")!;
    expect(tools.parentElement).toBe(tab.element);
    expect(list.parentElement).toBe(tab.element);
    expect(list.classList.contains("tab-scroll")).toBe(true);
    expect(list.contains(tools.querySelector(".friends-tools__filters"))).toBe(false);
    expect(names(list)).toEqual(["Annie"]);
  });

  it("keeps the search box hidden until there are friends", async () => {
    const { tab } = setup({ list: { list: fixtureList([]) } });
    await tab.show();
    expect(tab.element.querySelector<HTMLElement>(".friends-tools")?.hidden).toBe(true);
  });

  it("matches any part of a name, ignoring case and spaces around it", () => {
    const ann = fixtureFriend(1, { username: "BigAnn", online: "today" });
    expect(friendMatches(ann, "  gan ", new Set())).toBe(true);
    expect(friendMatches(ann, "bob", new Set())).toBe(false);
    expect(friendMatches(ann, "", new Set(["online"]))).toBe(false);
    expect(friendMatches(ann, "", new Set(["gift"]))).toBe(true);
  });
  describe("pins (beta 7)", () => {
    const pinButton = (tab: FriendsTab, userid: number): HTMLButtonElement => {
      const found = tab.element.querySelector<HTMLButtonElement>(`[data-userid="${userid}"] .friends-row__pin`);
      if (!found) throw new Error(`no pin on ${userid}`);
      return found;
    };

    it("puts pinned friends first, in the order they were pinned, and counts them", async () => {
      const { tab } = setup({
        list: {
          list: fixtureList([
            fixtureFriend(1, { username: "Ann", level: 3, online: "online" }),
            fixtureFriend(2, { username: "Bob", level: 9, pinnedAt: 200 }),
            fixtureFriend(3, { username: "Cat", level: 12, pinnedAt: 100 }),
          ]),
        },
      });
      await tab.show();
      expect(names(tab.element)).toEqual(["Cat", "Bob", "Ann"]);
      expect(tab.element.querySelector(".friends-summary__pins")?.textContent).toContain("2/10");
      expect(pinButton(tab, 2).getAttribute("aria-pressed")).toBe("true");
      expect(pinButton(tab, 1).getAttribute("aria-pressed")).toBe("false");
      expect(tab.element.querySelector('[data-userid="3"]')?.classList.contains("friends-row--pinned")).toBe(true);
    });

    it("marks a friend in another Map Room 2 world with its number, and says why", async () => {
      const { tab } = setup({
        list: {
          list: fixtureList([
            fixtureFriend(1, { username: "Ann", otherWorld: 3 }),
            fixtureFriend(2, { username: "Bob" }),
          ]),
        },
      });
      await tab.show();
      const mark = tab.element.querySelector<HTMLElement>('[data-userid="1"] .friends-row__world');
      expect(mark?.textContent).toBe("World 3");
      expect(mark?.title).toBe("Ann is in world 3. An alliance is one world, so you cannot ally.");
      expect(mark?.querySelector("img")).not.toBeNull();
      expect(tab.element.querySelector('[data-userid="2"] .friends-row__world')).toBeNull();
    });

    it("sorts a pinned friend before an online one", () => {
      const pinned = fixtureFriend(1, { username: "A", level: 1, online: null, pinnedAt: 5 });
      const online = fixtureFriend(2, { username: "B", level: 50, online: "online" });
      expect([online, pinned].sort(friendOrder).map((one) => one.username)).toEqual(["A", "B"]);
    });

    it("pins at once, asks the server, and moves the row to the top", async () => {
      const { tab, store, calls } = setup();
      await tab.show();
      pinButton(tab, 3).click();
      expect(store.isPinned(3)).toBe(true);
      await settle();
      expect(calls).toContainEqual(["pin", 3, true]);
      expect(names(tab.element)[0]).toBe("Cat");
      expect(pinButton(tab, 3).getAttribute("aria-pressed")).toBe("true");
    });

    it("unpins", async () => {
      const { tab, store, calls } = setup({
        list: {
          list: fixtureList([fixtureFriend(1, { username: "Ann", pinnedAt: 10 }), fixtureFriend(2, { username: "Bob" })]),
          pin: { pinned: false, pinnedCount: 0 },
        },
      });
      await tab.show();
      pinButton(tab, 1).click();
      await settle();
      expect(calls).toContainEqual(["pin", 1, false]);
      expect(store.isPinned(1)).toBe(false);
    });

    it("refuses an 11th pin without asking the server", async () => {
      const ten = Array.from({ length: 10 }, (_, i) => fixtureFriend(i + 1, { username: `P${i + 1}`, pinnedAt: i + 1 }));
      const { tab, store, calls } = setup({ list: { list: fixtureList([...ten, fixtureFriend(11, { username: "Eleven" })]) } });
      await tab.show();
      pinButton(tab, 11).click();
      await settle();
      expect(calls.some(([method]) => method === "pin")).toBe(false);
      expect(store.isPinned(11)).toBe(false);
      expect(tab.statusText).toBe(FRIENDS_TEXT.pinLimit(10));
    });

    it("puts the pin back when the server refuses it", async () => {
      const { tab, store } = setup({ list: { pin: refused("pinLimit") } });
      await tab.show();
      pinButton(tab, 2).click();
      await settle();
      expect(store.isPinned(2)).toBe(false);
      expect(tab.statusText).toBe(FRIENDS_TEXT.pinLimit(10));
      expect(names(tab.element)).toEqual(["Bob", "Ann", "Cat"]);
    });
  });
});

describe("Gift all (owner, 13 Nov 2026)", () => {
  it("sits beside the count when the screen hands it in, and is off once every friend has a gift today", async () => {
    const { api } = fixtureApi({ list: fixtureList([fixtureFriend(1), fixtureFriend(2, { giftSentToday: true })]) });
    const store = new FriendsStore({ api });
    const onGiftAll = vi.fn();
    const tab = new FriendsTab({ api, store, onFind: vi.fn(), onGiftAll });
    document.body.append(tab.element);
    await tab.show();
    const button = tab.element.querySelector<HTMLButtonElement>(".friends-tab__gift-all")!;
    expect(button.hidden).toBe(false);
    expect(button.disabled).toBe(false);
    button.click();
    expect(onGiftAll).toHaveBeenCalledOnce();
    store.markGifted(1);
    expect(button.disabled).toBe(true);
  });

  it("is not there without the screen's Gift all", async () => {
    const { tab } = setup();
    await tab.show();
    expect(tab.element.querySelector(".friends-tab__gift-all")).toBeNull();
  });
});
