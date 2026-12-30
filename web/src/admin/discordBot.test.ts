// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscordBotView, botWords, discordLink, type DiscordBotPanel, type OtherTicket } from "./discordBot";
import { STATUS_WORDS, SuggestionsView, type SuggestionLine, type SuggestionPage, type SuggestionPost } from "./suggestions";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const link = (id: string) => `https://discord.com/channels/1/${id}`;

const panel = (over: Partial<DiscordBotPanel> = {}): DiscordBotPanel => ({
  on: true,
  notSetUp: null,
  live: { state: "connected", reason: null, problems: [], lastEventAt: null, lastReadAt: null, listing: false, halt: null },
  waiting: { suggestions: 0, tickets: 0 },
  spent: { bot: 1, all: 3.5, limit: 20, others: 3, othersLimit: 15, usedUp: null },
  ...over,
});

const ticket = (over: Partial<OtherTicket> = {}): OtherTicket => ({
  channelId: "9",
  url: link("9"),
  kind: "ban_appeal",
  title: "Asks to lift a mute",
  summary: "Says the mute was a mistake.",
  sure: true,
  failed: false,
  openedAt: "2026-12-26T10:00:00Z",
  changedAt: null,
  closedAt: null,
  critical: null,
  finding: "",
  ...over,
});

const post = (threadId: string, over: Partial<SuggestionPost> = {}): SuggestionPost => ({
  threadId,
  title: `Post ${threadId}`,
  url: link(threadId),
  postedAt: "2026-12-26T10:00:00Z",
  category: "Yard",
  status: null,
  done: false,
  archived: false,
  reactions: 2,
  state: "read",
  suggested: { status: "already_exists", reason: "Release notes say so.", version: "9" },
  ...over,
});

const line = (posts: SuggestionPost[]): SuggestionLine => ({ key: "k1", title: "Longer nights", players: posts.length, reactions: 4, inGame: null, note: "", posts });
const page = (lines: SuggestionLine[], more = false): SuggestionPage => ({
  lines,
  counts: { open: 1, all: 5, under_review: 1, planned: 1, not_doing: 1, already_exists: 1, done: 0, noted: 0 },
  more,
});

const settle = () => new Promise((done) => setTimeout(done, 0));
const press = (root: Element, selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();

afterEach(() => document.body.replaceChildren());

describe("the Discord bot's page", () => {
  const view = async (bot: DiscordBotPanel, tickets: OtherTicket[] = [], more = false) => {
    const say = vi.fn();
    const calls = {
      panel: vi.fn(async () => ({ bot })),
      change: vi.fn(async (on: boolean) => ({ bot: { ...bot, on } })),
      tickets: vi.fn(async (offset: number) => (offset ? { tickets: [ticket({ channelId: "10", title: "Older" })], more: false } : { tickets, more })),
    };
    const made = new DiscordBotView({ say, calls: calls as never, now: () => NOW });
    document.body.append(made.element);
    await made.refresh();
    return { made, calls, say };
  };

  it("switches off with one press", async () => {
    const { made, calls, say } = await view(panel());
    expect(made.element.textContent).toContain("The Discord bot is on");
    press(made.element, "[data-on='false']");
    await settle();
    expect(calls.change).toHaveBeenCalledWith(false);
    expect(say).toHaveBeenCalledWith("Discord bot is off");
    expect(made.element.textContent).toContain("The Discord bot is off");
  });

  it("says in words what stops it", () => {
    const live = panel().live!;
    expect(botWords(panel({ notSetUp: "the bot key is missing" })).means).toContain("the bot key is missing");
    const spent = panel().spent;
    expect(botWords(panel({ spent: { ...spent, usedUp: "limit" } }))).toMatchObject({ title: "The Discord bot is waiting for next month", means: expect.stringContaining("$20") });
    const share = botWords(panel({ spent: { ...spent, usedUp: "share" } }));
    expect(share).toMatchObject({ level: "paused", title: "The Discord bot reads only tickets until next month" });
    expect(share.means).toContain("$15 for reports and suggestions is used up. Tickets are still read.");
    expect(botWords(panel({ live: { ...live, halt: "setup" } })).title).toBe("Claude refuses the bot");
    expect(botWords(panel({ live: { ...live, state: "refused", reason: "The bot key is wrong." } })).means).toContain("The bot key is wrong.");
    expect(botWords(panel({ live: { ...live, state: "down" } })).means).toContain("Nothing is lost");
    expect(botWords(panel({ on: false })).level).toBe("off");
    expect(botWords(panel({ live: null })).title).toContain("starting");
  });

  it("lists the other tickets with what they are about and a link, and older ones on a press", async () => {
    const { made } = await view(panel(), [ticket(), ticket({ channelId: "11", kind: null, failed: true, title: "", summary: "" })], true);
    const rows = made.element.querySelectorAll("[data-ticket]");
    expect(rows[0]!.textContent).toContain("Ban or mute");
    expect(rows[0]!.querySelector("a")!.getAttribute("href")).toBe(link("9"));
    expect(rows[1]!.textContent).toContain("could not read");
    press(made.element, "[data-more]");
    await settle();
    expect(made.element.querySelectorAll("[data-ticket]")).toHaveLength(3);
  });

  it("marks a critical ticket and shows what was found out, as plain text", async () => {
    const { made } = await view(panel(), [
      ticket({ critical: "open", finding: "Facts: <b>save</b> is empty.\nFix: give it back." }),
      ticket({ channelId: "11", critical: "solved" }),
      ticket({ channelId: "12" }),
    ]);
    const rows = [...made.element.querySelectorAll("[data-ticket]")];
    expect(rows.map((row) => row.querySelector(".chip")!.textContent)).toEqual(["Critical", "Critical, solved", "Ban or mute"]);
    expect(rows[0]!.querySelector(".discord-finding p")!.textContent).toBe("Facts: <b>save</b> is empty.\nFix: give it back.");
    expect(rows[0]!.querySelector("b")).toBeNull();
    expect(rows[2]!.querySelector(".discord-finding")).toBeNull();
  });

  it("shows players' words as text and links only to Discord", async () => {
    const { made } = await view(panel(), [ticket({ title: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)" })]);
    expect(made.element.querySelector("img")).toBeNull();
    expect(made.element.querySelector("[data-ticket] a")).toBeNull();
    expect(discordLink("https://discord.com.evil.example/channels/1/2", "x").tagName).toBe("SPAN");
  });
});

describe("the Suggestions page", () => {
  const view = async (lines: SuggestionLine[], bot = panel()) => {
    const say = vi.fn();
    const onFilter = vi.fn();
    const calls = {
      list: vi.fn(async (_filter: string, _sort: string, _offset: number) => page(lines)),
      tag: vi.fn(async (_id: string, _status: string) => ({})),
      apart: vi.fn(async (_id: string) => ({})),
      bot: vi.fn(async () => ({ bot })),
    };
    const made = new SuggestionsView({ say, onFilter, calls: calls as never, now: () => NOW });
    document.body.append(made.element);
    await made.refresh();
    return { made, calls, say, onFilter };
  };

  it("suggests a tag with its reason and version, and sets it on every untagged post of the line", async () => {
    const { made, calls, say } = await view([line([post("1"), post("2"), post("3", { status: "planned" })])]);
    expect(made.element.querySelector(".idea-why")!.textContent).toBe("Already exists since beta 9? Release notes say so.");
    press(made.element, "[data-tag='already_exists']");
    await settle();
    expect(calls.tag.mock.calls).toEqual([["1", "already_exists"], ["2", "already_exists"]]);
    expect(say).toHaveBeenCalledWith("2 posts tagged “Already exists” on Discord");
  });

  it("says which version has an idea, and leaves a post marked done alone", async () => {
    const built = { ...line([post("1", { done: true, suggested: null })]), inGame: { version: "13.4", asked: true } };
    const { made } = await view([built, { ...line([post("2", { status: "already_exists" })]), key: "k2", inGame: { version: "8", asked: false } }]);
    const rows = made.element.querySelectorAll("[data-line]");
    expect(rows[0]!.textContent).toContain("Built in beta 13.4");
    expect(rows[0]!.textContent).toContain("Done");
    expect(rows[0]!.querySelector("[data-tag]")).toBeNull();
    expect(rows[1]!.textContent).toContain("In the game since beta 8");
  });

  it("offers the other tags on a press, and all four when the bot is not sure", async () => {
    const { made } = await view([line([post("1")])]);
    expect(made.element.querySelectorAll("[data-tag]")).toHaveLength(1);
    press(made.element, "[data-key='other-k1']");
    expect(made.element.querySelectorAll("[data-tag]")).toHaveLength(4);
    const unsure = await view([line([post("1", { suggested: { status: null, reason: "Could be two ideas.", version: null } })])]);
    expect(unsure.made.element.textContent).toContain("Not sure. Could be two ideas.");
    expect([...unsure.made.element.querySelectorAll("[data-tag]")].map((button) => button.textContent)).toEqual(Object.values(STATUS_WORDS));
  });

  it("stops at the first post Discord refuses and says how far it got", async () => {
    const { made, calls, say } = await view([line([post("1"), post("2"), post("3")])]);
    calls.tag.mockImplementation(async (id) => {
      if (id === "2") throw new Error("no");
      return {};
    });
    press(made.element, "[data-tag='already_exists']");
    await settle();
    expect(calls.tag).toHaveBeenCalledTimes(2);
    expect(say.mock.calls[0]![0]).toContain("1 post tagged, then it stopped");
  });

  it("shows a line's posts and takes one off it", async () => {
    const { made, calls } = await view([line([post("1"), post("2")])]);
    expect(made.element.querySelector("[data-post]")).toBeNull();
    press(made.element, "[data-key='posts-k1']");
    expect(made.element.querySelectorAll("[data-post]")).toHaveLength(2);
    press(made.element, "[data-key='apart-2']");
    await settle();
    expect(calls.apart).toHaveBeenCalledWith("2");
  });

  it("asks the server for the filter picked and puts it in the address", async () => {
    const { made, calls, onFilter } = await view([line([post("1")])]);
    press(made.element, "[data-key='filter-planned']");
    await settle();
    expect(calls.list).toHaveBeenLastCalledWith("planned", "wanted", 0);
    expect(onFilter).toHaveBeenCalledWith("planned");
  });

  it("cannot tag while the bot is off, and says why", async () => {
    const { made } = await view([line([post("1")])], panel({ on: false, live: null }));
    expect(made.element.querySelector<HTMLButtonElement>("[data-tag]")!.disabled).toBe(true);
    expect(made.element.querySelector(".idea-notice")!.textContent).toContain("is off");
  });
});
