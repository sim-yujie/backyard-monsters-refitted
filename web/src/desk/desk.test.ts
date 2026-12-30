// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import { boot, type DeskApp } from "./app";
import { gate, plainDoubt } from "./places";
import type { SuggestionLine } from "../admin/suggestions";
import { readRoute, sectionOf } from "./route";

/** The new dashboard as the owner uses it: what a change from the server may and may not do to the page. */

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | null;
}

let calls: Call[] = [];
let owner = true;
let message = "";
let status = "new";
let thread: object[] = [];
let hasPicture = false;
let app: DeskApp | null = null;

const summary = () => ({
  id: 7, createdAt: "2026-12-28T08:00:00Z", userid: 42, username: "Maze", preview: message, gameVersion: "", screen: "", device: "", hasScreenshot: false, hasPicture,
  emailed: false, status, statusChangedAt: null, hasNotes: false, unreadReplies: 0, source: "game", discordNews: false, critical: null,
});
const detail = () => ({
  ...summary(), message, contactEmail: null, userAgent: "", screenSize: "", errors: [], screenshotType: null, pictureType: null, emailedAt: null, browser: "", ownerNotes: "",
  notesChangedAt: null, changes: [], thread, cannotReply: null, awards: [], discord: null,
});

const IDEA: SuggestionLine = {
  key: "g1", title: "Longer nights", players: 1, reactions: 3, inGame: null, note: "",
  posts: [{ threadId: "55", title: "Longer nights", url: "https://discord.com/channels/1/55", postedAt: "2026-12-01T00:00:00Z", category: "Social", status: "planned", done: false, archived: false, reactions: 3, state: "read", suggested: null }],
};
let idea = IDEA;

const answer = (call: Call): unknown => {
  const at = call.path.replace(/^.*\/admin/, "");
  if (!owner) return undefined;
  if (at === "/me") return { username: "Owner" };
  if (at === "/release-check") return { check: { verdict: "clear", critical: [], doubts: [], changesAt: null } };
  if (at === "/bugreports") return { reports: call.query.get("source") === "discord" || (call.query.get("filter") === "waiting" && status === "fixed") ? [] : [summary()], nextBefore: null };
  if (at === "/bugreports/7") return { report: detail() };
  if (at === "/bugreports/7/picture") return new Response("jpg");
  if (at === "/live/ticket") return Response.json({ reason: "noSocket" }, { status: 409 });
  if (at === "/players/42/page") {
    return {
      player: {
        userid: 42, username: "Maze", picture: { pic: "/avatars/owl.webp", photo: null }, bot: false, gameTeam: false, joinedAt: null, lastSeenAt: null, look: null, country: null, alliance: null, discordTag: null, emailMasked: "m•••@e•••.com",
        device: null, visits: [], yard: null, errors: [], shinyGiven: [],
      },
    };
  }
  if (at === "/discordbot") return { bot: { on: true, notSetUp: null } };
  if (at === "/discordbot/suggestions") return { lines: [idea], counts: {}, more: false };
  if (at === "/discordbot/suggestions/55/tag") {
    idea = { ...idea, posts: [{ ...idea.posts[0]!, status: null, done: true }] };
    return {};
  }
  if (at === "/discordbot/suggestions/g1/note") {
    idea = { ...idea, note: String(call.body!["note"]) };
    return {};
  }
  if (at === "/inbox") return { players: chatOpen ? [OPEN_CHAT] : [], counts: { all: chatOpen ? 1 : 0, reports: 0, filter: 0, slurs: 0 }, nextOffset: null };
  if (at === "/chatflags") return { players: [], nextOffset: null };
  if (at === "/inbox/closed") return { decisions: CLOSED_CHATS, nextOffset: null, count: 3 };
  if (at === "/chatcases/3" || at === "/chatcases/5") return { case: chatCaseOf(at.endsWith("3") ? 3 : 5, at.endsWith("3") ? "you smell of goo" : "new words"), award: { each: 25, first: 50 } };
  return Response.json({ error: "not in this test" }, { status: 500 });
};

let chatOpen = false;
const chatCaseOf = (id: number, words: string) => ({
  id, status: "dismissed", reported: { userid: 42, username: "Maze", banned: false, muted: false, gameTeam: false }, reports: 1, closed: null,
  messages: [{ id, channel: "world", message: words, ts: id * 1000, verified: true, reporters: [8], snapshot: { source: "log", lines: [{ userid: 8, name: "Pip", text: "stop it", at: 1 }, { userid: 42, name: "Maze", text: words, at: 2, reported: true }] } }],
  reporters: [{ userid: 8, username: "Pip", at: "2026-12-28T08:00:00Z", first: true, late: false, award: null }],
});
const closedChat = (more: object) => ({
  userid: 42, username: "Maze", closedAt: "2026-12-29T08:00:00Z", closedBy: 9, closedByName: "Owner", caseId: null, outcome: "dismiss", hours: null, note: null,
  messages: 1, reportedMessages: 1, reports: 1, uniqueReporters: 1, alsoReported: 0, filterOnlyLines: 0, preview: { text: "the first words", source: "report" }, flagLines: [], ...more,
});
const CLOSED_CHATS = [
  closedChat({ caseId: 3 }),
  closedChat({ closedAt: "2026-12-28T08:00:00Z", outcome: "warn", flagLines: [{ id: 1, channel: "world", message: "a caught word", shown: "a ****** word", words: ["caught"], severity: "swear", rule: "word", at: "2026-12-28T07:00:00Z", ts: 500 }] }),
  closedChat({ closedAt: "2026-12-27T08:00:00Z", caseId: 4 }),
];
const OPEN_CHAT = {
  userid: 42, username: "Maze", banned: false, muted: false, gameTeam: false, caseId: 5, reportedMessages: 1, reports: 1, uniqueReporters: 1, filterLines: 0, filterOnlyLines: 0, messages: 1, flagsUpTo: null,
  oldestAt: "2026-12-30T08:00:00Z", newestAt: "2026-12-30T08:00:00Z", preview: { text: "new words", source: "report" },
};

beforeEach(() => {
  calls = [];
  idea = IDEA;
  owner = true;
  chatOpen = false;
  status = "new";
  thread = [];
  hasPicture = false;
  message = "It <img src=x onerror=alert(1)> stopped";
  document.body.replaceChildren();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("scrollBy", () => undefined);
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const parsed = new URL(url, "http://localhost");
      const call = { method: init.method ?? "GET", path: parsed.pathname, query: parsed.searchParams, body: typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null };
      calls.push(call);
      const found = answer(call);
      if (found === undefined) return new Response("Not Found", { status: 404 });
      return found instanceof Response ? found : Response.json(found);
    }),
  );
});

afterEach(() => {
  app?.live.stop();
  app?.open.stop();
  app = null;
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/desk");
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const start = async (hash: string): Promise<void> => {
  history.replaceState(null, "", `/desk${hash}`);
  app = await boot();
  await settle();
};
/** What the live line does when the server says this part changed. */
const change = async (...topics: ("reports" | "tickets")[]): Promise<void> => {
  (app!.live as unknown as { options: { onChange: (topics: ReadonlySet<string>) => void } }).options.onChange(new Set(topics));
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  await settle();
};

describe("the new dashboard", () => {
  it("shows nothing of itself to anyone but the owner", async () => {
    owner = false;
    await start("");
    expect(app).toBeNull();
    expect(document.body.textContent).toContain("Not found");
    expect(document.querySelector("nav")).toBeNull();
    expect(calls.map((call) => call.path.replace(/^.*\/admin/, ""))).toEqual(["/me"]);
  });

  it("lights Suggestions in the menu on a suggestion, never Cases (owner, 30 Dec)", async () => {
    const lit = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>(".nav [aria-current]")].map((one) => one.dataset["key"]);
    await start("#/cases?show=ideas");
    expect(lit()).toEqual(["nav-ideas"]);
    expect(document.querySelector("h1")?.textContent).toBe("Suggestions");
    for (const [hash, section] of [
      ["#/case/idea-g1", "ideas"],
      ["#/cases?show=ideas.planned", "ideas"],
      ["#/case/report-7", "cases"],
      ["#/cases?show=closed", "cases"],
      ["#/player/2503", "players"],
      ["#/more/ideas", "more"],
      ["#/now", "now"],
    ] as const) expect(sectionOf(readRoute(hash)), hash).toBe(section);
  });

  it("changes an answered suggestion to Done, and keeps the owner's note", async () => {
    await start("#/case/idea-g1");
    const key = (name: string) => document.querySelector<HTMLElement>(`[data-key="${name}"]`)!;
    expect(document.body.textContent).toContain("Your answer is “Planned”");
    expect(key("tag-ask").hasAttribute("disabled")).toBe(true);
    key("tag-done").click();
    await settle();
    key("tag-ask").click();
    await settle();
    key("tag-yes").click();
    await settle();
    expect(calls.filter((call) => call.path.endsWith("/tag")).map((call) => call.body)).toEqual([{ status: "done", was: "planned" }]);
    await vi.waitFor(() => expect(document.body.textContent).toContain("Your answer is “Done”"), 3_000);

    const box = document.querySelector<HTMLTextAreaElement>("#note")!;
    box.value = "With the chat rework";
    box.dispatchEvent(new Event("input"));
    await settle();
    key("note-save").click();
    await settle();
    expect(calls.filter((call) => call.path.endsWith("/note")).map((call) => call.body)).toEqual([{ note: "With the chat rework" }]);
    expect(document.querySelector('[data-key="note-save"]')).toBeNull();
    expect(box.value).toBe("With the chat rework");
  });

  it("shows what the player wrote on a closed chat report (owner, 30 Dec)", async () => {
    await start("#/case/chat-42");
    const cases = [...document.querySelectorAll(".closedcase")].map((one) => one.textContent);
    expect(cases).toHaveLength(3);
    expect(cases[0]).toContain("you smell of goo");
    expect(cases[0]).toContain("stop it");
    expect(cases[1]).toContain("Warned");
    expect(cases[1]).toContain("a caught word");
    // A case that cannot be read still shows its first line, and does not take the page with it.
    expect(cases[2]).toContain("the first words");
    expect(cases[2]).toContain("could not be read");
  });

  it("keeps an open chat report first, with the words of earlier ones folded beside it", async () => {
    chatOpen = true;
    await start("#/case/chat-42");
    expect(document.querySelector(".closedcase")).toBeNull();
    expect(document.querySelector(".evidence")?.textContent).toContain("new words");
    const folded = document.querySelector<HTMLDetailsElement>('[data-key^="wrote-3-"]')!;
    expect(folded.open).toBe(false);
    expect(folded.textContent).toContain("you smell of goo");
  });

  it("shows a player's words as text, never as a page", async () => {
    await start("#/case/report-7");
    expect(document.body.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it("shows a report's picture without a press, loads it once, and opens it large on a press", async () => {
    hasPicture = true;
    URL.createObjectURL = () => "blob:shot";
    URL.revokeObjectURL = () => undefined;
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
    };
    await start("#/case/report-7");
    const shown = document.querySelector<HTMLImageElement>(".thread img")!;
    expect(shown.src).toBe("blob:shot");
    status = "working";
    thread = [{ id: "m1", from: "owner", text: "Thank you", at: "2026-12-28T09:00:00Z", unread: false }];
    await change("reports");
    expect(document.querySelector(".thread img")).toBe(shown);
    expect(calls.filter((call) => call.path.endsWith("/bugreports/7/picture"))).toHaveLength(1);
    shown.click();
    const large = document.querySelector<HTMLDialogElement>("#pic")!;
    expect(large.open).toBe(true);
    // Another page never opens under a large picture, and the picture in the case stays good for the next press.
    const forgotten = vi.spyOn(URL, "revokeObjectURL");
    location.hash = "#/cases";
    await settle();
    expect(large.open).toBe(false);
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it("keeps typed words, focus and caret when a change arrives, and holds the player's new words behind a button", async () => {
    await start("#/case/report-7");
    const reply = document.querySelector<HTMLTextAreaElement>("#reply")!;
    reply.focus();
    reply.value = "We are looking into it";
    reply.dispatchEvent(new Event("input"));
    reply.setSelectionRange(4, 4);
    status = "working";
    thread = [{ id: "m1", from: "player", text: "still <b>broken</b>", at: "2026-12-28T09:00:00Z", unread: true }];
    await change("reports");
    expect(document.body.textContent).not.toContain("still <b>broken</b>");
    expect(document.querySelector<HTMLSelectElement>(".status select")!.value).toBe("working");
    expect(document.querySelector("#reply")).toBe(reply);
    expect(document.activeElement).toBe(reply);
    expect(reply.value).toBe("We are looking into it");
    expect(reply.selectionStart).toBe(4);
    // Read again in the background: that is not the owner reading it.
    expect(calls.filter((call) => call.path.endsWith("/bugreports/7")).map((call) => call.query.get("peek"))).toEqual([null, "1"]);
    [...document.querySelectorAll("button")].find((button) => button.textContent!.includes("1 new message"))!.click();
    await settle();
    expect(document.body.textContent).toContain("still <b>broken</b>");
    expect(document.querySelector("#reply")).toBe(reply);
    expect(reply.value).toBe("We are looking into it");
  });

  it("keeps an unsent reply when the owner looks at another place and comes back", async () => {
    await start("#/case/report-7");
    const reply = document.querySelector<HTMLTextAreaElement>("#reply")!;
    reply.value = "Half a sentence";
    reply.dispatchEvent(new Event("input"));
    for (const hash of ["#/more", "#/case/report-7"]) {
      history.replaceState(null, "", `/desk${hash}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      await settle();
    }
    expect(document.querySelector<HTMLTextAreaElement>("#reply")!.value).toBe("Half a sentence");
  });

  it("reads only what changed, and takes a closed report off the list by itself", async () => {
    await start("#/cases?show=game");
    expect(document.querySelectorAll(".wait li")).toHaveLength(1);
    status = "fixed";
    calls = [];
    await change("reports");
    expect(document.querySelectorAll(".wait li")).toHaveLength(0);
    expect(calls.some((call) => call.path.includes("photo"))).toBe(false);
  });

  it("empties the page when the owner signs out in this browser", async () => {
    await start("#/case/report-7");
    localStorage.removeItem(SESSION_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: SESSION_STORAGE_KEY }));
    expect(document.body.textContent).toContain("Not found");
    expect(document.body.textContent).not.toContain("Maze");
  });

  it("shows the kind's own icon in a list, says nothing of a report that only waits, and the player's picture on the case", async () => {
    await start("#/cases?show=game");
    const row = document.querySelector(".wait li")!;
    expect(row.querySelector("img")!.getAttribute("src")).toContain("/ui/icons/mail-64.webp");
    expect(row.querySelector(".end")!.textContent).not.toMatch(/New|Waiting|Open/);
    app!.live.stop();
    app!.open.stop();
    await start("#/case/report-7");
    expect(document.querySelector(".pcard img.face")!.getAttribute("src")).toContain("/avatars/owl.webp");
    expect([...document.querySelectorAll(".status option")].map((one) => one.textContent)).toEqual(["Waiting", "Working on it", "Fixed", "Won't fix"]);
  });

  it("puts the player and the status under the heading where there is no room beside the case", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await start("#/case/report-7");
    expect(document.querySelector(".chead")!.nextElementSibling!.querySelector(".status select")).not.toBeNull();
    expect(document.querySelector(".side .status")).toBeNull();
    expect(document.querySelector(".side #note")).not.toBeNull();
  });

  it("says itself which colours it uses when it follows the device, and saves no choice", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("dark"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await start("");
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(localStorage.getItem("bymr-admin-theme")).toBeNull();
  });

  it("names no server setting outside More > helpers", () => {
    expect(plainDoubt("The Discord bot is off: not set up (DISCORD_BOT_TOKEN is empty).")).toBe("The Discord bot is off: not set up.");
    expect(plainDoubt("The Discord bot is off: ANTHROPIC_API_KEY is empty.")).toBe("The Discord bot is off: a setting on the server is missing or wrong.");
    expect(plainDoubt("The bot could not read 2 tickets.")).toBe("The bot could not read 2 tickets.");
  });

  it("says so when it cannot tell whether a release is safe", () => {
    expect(gate({ verdict: "blocked", critical: [], doubts: [] } as never, null).textContent).toContain("blocked");
    expect(gate({ verdict: "clear", critical: [], doubts: [] } as never, null).textContent).toContain("Nothing blocks");
    const unsure = gate({ verdict: "unknown", critical: [], doubts: ["The Discord bot is switched off."] } as never, null).textContent;
    expect(unsure).toContain("Cannot tell");
    expect(unsure).toContain("switched off");
    expect(gate(null, "no answer").textContent).toContain("Cannot tell");
  });

  it("reads its addresses, and sends an unknown one to Now", () => {
    expect(readRoute("#/case/report-12")).toEqual({ place: "case", kind: "report", id: "12" });
    expect(readRoute("", "?bug=12")).toEqual({ place: "case", kind: "report", id: "12" });
    expect(readRoute("#/cases?show=chat&q=goo")).toEqual({ place: "cases", show: "chat", q: "goo" });
    expect(readRoute("#/player/42")).toEqual({ place: "player", id: 42 });
    for (const odd of ["#/player/x", "#/case/report-1x", "#/case/evil-1", "#/nowhere", ""]) expect(readRoute(odd).place).toBe("now");
  });
});
