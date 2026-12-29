// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { RepairPreview, RepairsView } from "./calls";
import type { Desk } from "./frame";
import { CriticalForm, RepairPanel } from "./repair";

/** The repair panel: nothing goes to the server as done without the look, the reason and the last press. */

interface Sent {
  path: string;
  body: Record<string, any>;
}
let sent: Sent[] = [];
let answers: ((call: Sent) => Response | object | "offline")[] = [];
let view: RepairsView;

const preview = (more: Partial<RepairPreview> = {}): RepairPreview => ({
  kind: "shiny", title: "Give back Shiny", yard: "Main yard", changes: [{ label: "Shiny", before: "100", after: "150 (+50)" }], same: "The rest stays.", warnings: [], message: "Here is your Shiny.", seen: "a".repeat(32), ...more,
});
const record = (more: object = {}) => ({ id: 1, userid: 42, kind: "shiny", yard: "Main yard", title: "Give back Shiny", reason: "x", message: null, changes: [], bugReportId: null, ticketId: null, delivery: null, at: "2026-12-29T08:00:00Z", ...more });
const refusal = (reason: string, more: object = {}) => Response.json({ error: `Refused: ${reason}`, reason, ...more }, { status: 409 });

const desk = { drafts: new Map<string, string>(), say: vi.fn() } as unknown as Desk;
const settle = () => new Promise((done) => setTimeout(done, 0)).then(() => new Promise((done) => setTimeout(done, 0)));
const panel = async (options: Partial<ConstructorParameters<typeof RepairPanel>[2]> = {}) => {
  const made = new RepairPanel(desk, { userid: 42, username: "Maze" }, { key: "t", facts: () => null, changed: () => undefined, ...options });
  document.body.replaceChildren(made.element);
  await settle();
  return made;
};
const press = async (words: string) => {
  const button = [...document.querySelectorAll("button")].find((one) => one.textContent === words && !one.closest("[hidden]"));
  if (!button) throw new Error(`no button "${words}" in: ${document.body.textContent}`);
  button.click();
  await settle();
};
const type = (selector: string, words: string) => {
  const field = document.querySelector<HTMLInputElement>(selector)!;
  field.value = words;
  field.dispatchEvent(new Event("input"));
};
const pick = (value: string) => {
  const radio = document.querySelector<HTMLInputElement>(`input[type=radio][value=${value}]`)!;
  radio.checked = true;
  radio.dispatchEvent(new Event("change"));
};
const confirms = () => sent.filter(({ path }) => path.endsWith("/repairs"));
const text = () => document.body.textContent!;

beforeEach(() => {
  sent = [];
  answers = [];
  desk.drafts.clear();
  view = {
    yards: [{ baseid: null, name: "Main yard", problems: [], jobs: { running: 2, waiting: 0, busy: 2 }, workers: 5 }],
    holds: { resources: { cap: 1000, held: { r1: 1, r2: 2, r3: 3, r4: 4 } }, monsters: [{ id: "C1", name: "Pokey", housed: 3, space: 10 }], shiny: 100 },
    limits: { resource: { once: 500, day: 900 }, shiny: { once: 50, day: 80 }, monsterSpace: { once: 100, day: 200 } },
    today: { r1: 0, r2: 0, r3: 0, r4: 0, space: 0, shiny: 60 },
    account: true,
    repairs: [],
  };
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("scrollBy", () => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const { pathname } = new URL(url, "http://localhost");
      if ((init.method ?? "GET") === "GET") return Response.json(view);
      const call = { path: pathname, body: JSON.parse(init.body as string) as Record<string, any> };
      sent.push(call);
      const answer = answers.shift()?.(call) ?? { error: 0 };
      if (answer === "offline") throw new TypeError("Failed to fetch");
      return answer instanceof Response ? answer : Response.json(answer);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("the repair panel", () => {
  it("says when nothing is stuck, and has no button to finish a job that only runs", async () => {
    await panel();
    expect(text()).toContain("Nothing is stuck.");
    expect(text()).toContain("2 jobs running normally");
    expect(text()).toContain("cannot be finished from here");
    expect(text()).not.toContain("Finish it now");
    // What is left of the day, not of one repair.
    expect(text()).toContain("You can give 20 now");
  });

  it("opens what is stuck, and offers only the fixes the server names", async () => {
    view.yards[0]!.problems = [{ id: "building:5:tooLong", what: "Sniper Tower, level 4", why: "Too long.", job: "Upgrade to level 5", fixes: ["restart"] }];
    await panel();
    expect(document.querySelector<HTMLDetailsElement>("[data-fix=stuck]")!.open).toBe(true);
    expect(document.querySelector<HTMLDetailsElement>("[data-fix=give]")!.open).toBe(false);
    answers = [() => ({ preview: preview({ kind: "stuck" }) })];
    await press("Set it going");
    expect(sent).toEqual([{ path: expect.stringMatching(/players\/42\/repairs\/preview$/), body: { repair: { kind: "stuck", problem: "building:5:tooLong", fix: "restart" } } }]);
    // The player is told of a stuck job only when the owner wants it.
    expect(document.querySelector<HTMLInputElement>("input[id^=repair-send-]")!.checked).toBe(false);
  });

  it("shows the change, wants a reason, then sends exactly what was shown", async () => {
    await panel({ from: { reportId: 7 } });
    type("input[id^=give-shiny]", "50");
    answers = [() => ({ preview: preview() }), () => ({ repair: record(), already: false })];
    await press("See what will change");
    expect(text()).toContain("150 (+50)");
    expect(confirms()).toEqual([]);
    await press("Yes, give it back");
    expect(confirms()).toEqual([]);
    expect(text()).toContain("Say why");
    type("input[id^=repair-why-]", "Lost in the update");
    type("textarea[id^=repair-tell-]", "My own words");
    await press("Yes, give it back");
    expect(confirms().map(({ body }) => body)).toEqual([{ repair: { kind: "shiny", amount: 50 }, seen: "a".repeat(32), requestId: expect.any(String), reason: "Lost in the update", message: "My own words", reportId: 7 }]);
    expect(text()).toContain("Done for Maze: Give back Shiny.");
    // Emptied, so the same amount is not given again by accident.
    expect(document.querySelector<HTMLInputElement>("input[id^=give-shiny]")!.value).toBe("");
    expect([...desk.drafts.values()].join("")).toBe("");
  });

  it("when something changed: nothing was done, the new look is shown, and it needs another press", async () => {
    await panel();
    type("input[id^=give-shiny]", "50");
    answers = [() => ({ preview: preview() }), () => refusal("changed", { preview: preview({ seen: "b".repeat(32), changes: [{ label: "Shiny", before: "900", after: "950 (+50)" }] }) }), () => ({ repair: record(), already: false })];
    await press("See what will change");
    type("input[id^=repair-why-]", "Lost");
    await press("Yes, give it back");
    expect(text()).toContain("Something changed since you looked, and nothing was done");
    expect(text()).toContain("950 (+50)");
    expect(confirms()).toHaveLength(1);
    await press("Yes, give it back");
    expect(confirms()[1]!.body.seen).toBe("b".repeat(32));
    expect(confirms()[1]!.body.requestId).not.toBe(confirms()[0]!.body.requestId);
  });

  it("when the answer got lost, a second press is the same press, so it is never done twice", async () => {
    await panel();
    type("input[id^=give-shiny]", "50");
    answers = [() => ({ preview: preview() }), () => "offline", () => ({ repair: record(), already: true })];
    await press("See what will change");
    type("input[id^=repair-why-]", "Lost");
    await press("Yes, give it back");
    expect(text()).toContain("not certain that this was done");
    await press("Yes, give it back");
    expect(confirms()).toHaveLength(2);
    expect(confirms()[1]!.body.requestId).toBe(confirms()[0]!.body.requestId);
  });

  it("changes an email only with the tick, and says when the old address could not be told", async () => {
    await panel();
    pick("changeEmail");
    type("input[id^=email-]", "new@example.com");
    answers = [() => ({ preview: preview({ kind: "changeEmail", title: "Change the email", yard: null, message: null }) }), () => ({ repair: record({ kind: "changeEmail", delivery: "failed" }), already: false })];
    document.querySelector<HTMLButtonElement>("[data-key=account-look]")!.click();
    await settle();
    expect(text()).toContain("New email: new@example.com");
    type("input[id^=repair-why-]", "Lost their mailbox");
    await press("Yes, change the email");
    expect(confirms()).toEqual([]);
    expect(text()).toContain("Tick that you checked");
    const tick = document.querySelector<HTMLInputElement>("input[id^=repair-check-]")!;
    tick.checked = true;
    tick.dispatchEvent(new Event("change"));
    await press("Yes, change the email");
    expect(confirms()[0]!.body).toMatchObject({ checked: true, message: null, repair: { kind: "changeEmail", email: "new@example.com" } });
    expect(text()).toContain("the old address could not be told");
    // An email is never kept as a draft.
    expect(JSON.stringify([...desk.drafts])).not.toContain("example.com");
  });

  it("a refusal says why and leaves what was typed; news from the server does too", async () => {
    const made = await panel();
    pick("resources");
    type("input[id^=give-r2]", "12,000");
    answers = [() => refusal("overLimit")];
    await press("See what will change");
    expect(sent[0]!.body).toEqual({ repair: { kind: "resources", r2: 12_000 } });
    expect(text()).toContain("Refused: overLimit");
    view = { ...view, today: { ...view.today, r2: 400 } };
    await new Promise((done) => setTimeout(done, 1_050));
    await made.refresh(new Set(["repairs"]) as never);
    expect(document.querySelector<HTMLInputElement>("input[id^=give-r2]")!.value).toBe("12,000");
  });
});

describe("a critical ticket", () => {
  it("is set only with a note, by a press", async () => {
    const done = vi.fn();
    const form = new CriticalForm(desk, "report-7", () => "995000000000001", done);
    document.body.replaceChildren(form.element);
    form.show(true, true);
    expect(text()).toContain("still blocks the next release");
    await press("It is solved");
    expect(sent).toEqual([]);
    expect(text()).toContain("Write a short note first.");
    type("textarea", "Gave it back");
    await press("It is solved");
    expect(sent).toEqual([{ path: expect.stringMatching(/tickets\/995000000000001\/critical$/), body: { state: "solved", note: "Gave it back" } }]);
    expect(done).toHaveBeenCalledOnce();
  });
});
