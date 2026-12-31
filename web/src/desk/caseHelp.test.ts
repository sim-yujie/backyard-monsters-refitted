// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { CaseSuggestion, CaseView } from "./calls";
import { CaseHelp, Draft } from "./caseHelp";
import { FactList } from "./facts";
import type { Desk } from "./frame";

/** What Claude suggests about a case: shown as a suggestion, never done or sent by itself. */

const suggestion = (more: Partial<CaseSuggestion> = {}): CaseSuggestion => ({
  state: "done", why: null, askedAt: "2026-12-29T08:00:00.000Z", canAsk: true, translation: null,
  cause: { text: "The <b>timer</b> is wrong.", sure: "likely", facts: [{ n: 2, changed: false }] },
  check: "", repair: { kind: "stuck", baseid: null, problem: "building:5:tooLong", fix: "restart", words: "Set it going", why: "It never ends.", state: "open" },
  draft: { text: "Wir haben den Turm repariert.", english: "We repaired the tower.", language: "German", lock: "Do the repair first, or change the text." }, ...more,
});
const base = (more: Partial<CaseView> = {}): CaseView => ({
  key: "report-7", facts: [{ id: "version", label: "Game version", value: "13.1", source: "The report", at: null }, { id: "stuck", label: "Stuck", value: "Sniper Tower", source: "The yard now", at: null }],
  suggestion: suggestion(), group: [], players: 1, many: false, maybe: [], hand: null, finding: "", critical: null, ...more,
});

let view: CaseView | null;
let sent: { path: string; body: unknown }[] = [];
const desk = { drafts: new Map<string, string>(), say: vi.fn() } as unknown as Desk;
const settle = () => new Promise((done) => setTimeout(done, 0)).then(() => new Promise((done) => setTimeout(done, 0)));
const text = () => document.body.textContent!;
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === words && !one.closest("[hidden]"));
const press = async (words: string) => {
  const found = button(words);
  if (!found) throw new Error(`no button "${words}" in: ${text()}`);
  found.click();
  await settle();
};
const start = vi.fn(() => true);
const open = async () => {
  const facts = new FactList();
  const help: CaseHelp = new CaseHelp(desk, "report-7", { facts, changed: () => facts.show(help?.facts() ?? [], false), start });
  document.body.replaceChildren(help.translation, help.cause, facts.element, help.repeats, help.fix, help.hand, help.mark.element);
  await settle();
  return help;
};

beforeEach(() => {
  sent = [];
  view = base();
  desk.drafts.clear();
  start.mockClear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("scrollBy", () => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") sent.push({ path: new URL(url, "http://localhost").pathname.replace(/^.*\/admin/, ""), body: JSON.parse(init.body as string) });
      return view ? Response.json({ error: 0, case: view }) : Response.json({ error: "Gone", reason: "notFound" }, { status: 409 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("a case that thinks along", () => {
  it("shows the cause as a suggestion, as plain text, and points at its facts", async () => {
    await open();
    const box = document.querySelector(".guess")!;
    expect(box.textContent).toContain("Claude's suggestion, likely");
    expect(box.querySelector("b")).toBeNull();
    await press("Stuck");
    expect(document.querySelector(".pointed")!.textContent).toContain("Sniper Tower");
  });

  it("folds the facts the cause does not rest on, keeps their numbers, and opens the fold for one that is asked for", async () => {
    const more = ["a", "b", "c"].map((id) => ({ id, label: id, value: id, source: "The yard now", at: null }));
    view = base({ facts: [...base().facts, ...more] });
    await open();
    const fold = document.querySelector<HTMLDetailsElement>('[data-key="more-facts"]')!;
    expect(fold.open).toBe(false);
    expect(fold.textContent).toContain("4 more facts");
    expect([...document.querySelectorAll("ol.facts > li")].map((one) => one.getAttribute("value"))).toEqual(["2", "1", "3", "4", "5"]);
  });

  it("puts errors and what is stuck, full or old first, and says what was found in order on the fold", async () => {
    const fact = (id: string, label: string, unusual?: boolean) => ({ id, label, value: `${label} words`, source: "The yard now", at: null, ...(unusual && { unusual }) });
    view = base({ suggestion: suggestion({ cause: null }), facts: [fact("version", "Game version"), fact("device", "Device"), fact("stuck-none", "Stuck"), fact("storage", "Storage", true), fact("shiny", "Shiny")] });
    await open();
    const fold = document.querySelector<HTMLDetailsElement>('[data-key="more-facts"]')!;
    expect(document.querySelector("ol.facts")!.textContent).toContain("Storage words");
    expect(fold.querySelector("summary")!.textContent).toBe("4 more factsThe game is the live version, nothing is stuck. Device, Shiny");
    // Folded, never dropped.
    expect(document.querySelectorAll("ol.facts > li")).toHaveLength(5);
  });

  it("gives each sentence of a longer cause a line of its own", async () => {
    view = base({ suggestion: suggestion({ cause: { text: "The map stopped loading. The connection dropped at 14:02. Two files were missing, e.g. the scenes.", sure: "possible", facts: [{ n: 1, changed: false }] } }) });
    await open();
    expect(document.querySelector(".guess .big")!.textContent).toBe("The map stopped loading.");
    expect(document.querySelectorAll(".guess .points li")).toHaveLength(2);
  });

  it("shows errors as an itemized list, with the exact text folded away", async () => {
    const one = { place: "", screen: "", gameVersion: "13.1", lastSeen: null, others: 0 };
    view = base({ facts: [{ id: "sent", label: "Errors just before", value: "raw", source: "The report", at: null, errors: [
      { ...one, message: "19:37:50 error: Cannot read 'x' (https://game.test/static/chat-DCiCo8ok.js:1:2)" },
      { ...one, message: "19:38:10 error: Cannot read 'x' (https://game.test/static/chat-DCiCo8ok.js:1:2)", others: 3 },
    ] }] });
    await open();
    expect(document.querySelectorAll(".errs > li")).toHaveLength(1);
    expect(document.querySelector(".errs .times")!.textContent).toBe("2 times");
    expect(document.querySelector(".errs .names")!.textContent).toContain("chat");
    expect(document.querySelector<HTMLDetailsElement>(".errs details")!.open).toBe(false);
    expect(text()).toContain("3 other players had one of these too.");
  });

  it("says why there is no suggestion and keeps the facts", async () => {
    view = base({ suggestion: suggestion({ state: "waiting", why: "This month's $20 for Claude is used up.", askedAt: null, canAsk: false, cause: null, repair: null, draft: null }) });
    await open();
    expect(text()).toContain("No suggestion. This month's $20 for Claude is used up.");
    expect(text()).toContain("Sniper Tower");
    expect(document.querySelector(".guess")).toBeNull();
    expect(button("Ask Claude")).toBeUndefined();
  });

  it("opens the usual preview for a suggested repair and does nothing itself; one that does not apply has no button", async () => {
    const help = await open();
    await press("See what will change");
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ kind: "stuck", fix: "restart" }));
    expect(sent).toEqual([]);
    help.take(base({ suggestion: suggestion({ repair: { ...suggestion().repair!, state: "gone" } }) }));
    expect(text()).toContain("does not apply any more");
    expect(button("See what will change")).toBeUndefined();
  });

  it("hands over with a note, only on the second press, and takes back", async () => {
    await open();
    await press("Hand it to Claude");
    expect(sent).toEqual([]);
    document.querySelector<HTMLTextAreaElement>("#hand-note")!.value = "Look at the timer";
    view = base({ hand: { state: "with", at: "2026-12-29T09:00:00Z", note: "Look at the timer", result: null, words: "", backAt: null } });
    await press("Hand it over");
    expect(sent).toEqual([{ path: "/cases/report-7/hand", body: { note: "Look at the timer" } }]);
    expect(text()).toContain("With Claude for a code fix");
    view = base();
    await press("Take it back");
    expect(sent.at(-1)!.path).toBe("/cases/report-7/take-back");
    expect(button("Hand it to Claude")).toBeDefined();
  });

  it("takes another player's case out of the group by its own address", async () => {
    view = base({ players: 6, many: true, group: [{ key: "ticket-99", page: "report-8", userid: 1, username: "Ann", line: "Tower stuck", at: "2026-12-29T08:00:00Z", open: true, answered: false, by: "server", canWrite: false }] });
    await open();
    expect(text()).toContain("5 more players have the same problem");
    // Many players: offered as the reason, not set.
    expect(document.querySelector<HTMLDetailsElement>(".markform")!.open).toBe(true);
    expect(document.querySelector<HTMLSelectElement>("#mark-why")!.value).toBe("many_players");
    await press("Not the same");
    expect(sent).toEqual([{ path: "/cases/report-8/split", body: {} }]);
  });
});

describe("the draft in the reply box", () => {
  const make = () => {
    const box = document.createElement("textarea");
    box.id = "reply";
    const draft = new Draft(box, "Your reply", (words) => Object.assign(document.createElement("button"), { textContent: words }), () => undefined);
    document.body.replaceChildren(draft.head.element, box, draft.foot.element);
    const type = (words: string) => {
      box.value = words;
      box.dispatchEvent(new Event("input"));
    };
    return { box, draft, type };
  };

  it("is locked while it says something that is not so, in either language, until the words change", () => {
    const { box, draft, type } = make();
    draft.take(suggestion(), null);
    expect(box.value).toBe("Wir haben den Turm repariert.");
    expect(text()).toContain("Draft by Claude, not sent");
    expect(text()).toContain("We repaired the tower.");
    expect(draft.lock).toContain("Do the repair first");
    type(" We  repaired the tower. ");
    expect(draft.lock).not.toBeNull();
    type("We are looking into it.");
    expect(draft.lock).toBeNull();
    expect(text()).not.toContain("Draft by Claude");
    draft.take(suggestion({ draft: { ...suggestion().draft!, lock: null } }), null);
    expect(box.value).toBe("We are looking into it.");
  });

  it("a newer draft replaces only an untouched one; one from before the last answer is not put in", () => {
    const { box, draft } = make();
    draft.take(suggestion(), null);
    draft.take(suggestion({ draft: { text: "Two", english: "Two", language: "English", lock: null } }), null);
    expect(box.value).toBe("Two");
    const again = make();
    again.draft.take(suggestion(), "2026-12-29T09:00:00.000Z");
    expect(again.box.value).toBe("");
    expect(button("Use Claude's earlier draft")).toBeDefined();
  });
});

describe("the player's words in English", () => {
  const spanish = { text: "My tower is <b>stuck</b>.\n\nIt still is.", language: "Spanish" };

  it("is shown as Claude's translation, as plain text, and says it is never sent", async () => {
    view = base({ suggestion: suggestion({ translation: spanish }) });
    const help = await open();
    help.showTranslation("2026-12-29T07:00:00.000Z");
    const shown = help.translation.textContent!;
    expect(shown).toContain("In English, translated by Claude from Spanish");
    expect(shown).toContain(spanish.text);
    expect(shown).toContain("never sent to the player");
    expect(shown).not.toContain("not in it yet");
    expect(help.translation.querySelector("b")).toBeNull();
    help.showTranslation("2026-12-29T09:00:00.000Z");
    expect(help.translation.textContent).toContain("The newest message is not in it yet.");
  });

  it("nothing extra without one: English, not asked, or an answer from before", async () => {
    const help = await open();
    help.showTranslation(null);
    expect(help.translation.childElementCount).toBe(0);
    const { translation: _none, ...before } = suggestion();
    view = base({ suggestion: before as CaseSuggestion });
    await help.ask();
    help.showTranslation(null);
    expect(help.translation.childElementCount).toBe(0);
  });
});
