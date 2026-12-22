// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocalRoute, ApiError } from "@/api/http";
import { DominionSeasonView, seasonWords, utcSeconds, type DominionPanel } from "./dominion";

const START = Date.UTC(2030, 0, 1) / 1000;
const panel = (over: Partial<DominionPanel> = {}): DominionPanel => ({
  now: START - 86400, enabled: true, startsAt: START, endsAt: START + 1209600, resultsUntil: START + 1814400, opensAt: START - 604800,
  registration: "auto", registrationOpen: true, phase: "before", pinned: false, drawn: false, registered: 3, worlds: 0, bots: 0,
  problems: [], updatedAt: null, log: [], ...over,
});
const route = vi.fn();
let view: DominionSeasonView;

beforeEach(async () => {
  setLocalRoute(route);
  route.mockImplementation(async (_method: string, _path: string, body?: { action?: string; newSeason?: boolean }) => {
    if (body?.action === "schedule" && !body.newSeason) {
      throw new ApiError("They must register again.", { status: 409, body: { reason: "confirmNew" } });
    }
    return { error: 0, ...panel() };
  });
  view = new DominionSeasonView({ say: vi.fn() });
  document.body.append(view.element);
  await view.refresh();
});
afterEach(() => {
  setLocalRoute(null);
  route.mockReset();
  document.body.replaceChildren();
});

const press = (words: string) => [...view.element.querySelectorAll("button")].find((b) => b.textContent === words)!.click();
const sent = () => route.mock.calls.filter(([method]) => method === "POST").map(([, , body]) => body);

it("reads the date boxes as UTC", () => {
  expect(utcSeconds("2030-01-01", "00:00")).toBe(START);
  expect(utcSeconds("", "00:00")).toBeNull();
});

it("switches the event and registration", async () => {
  expect(view.element.textContent).toContain("3 registered players. Bots fill the empty places");
  press("Off");
  await vi.waitFor(() => expect(sent()).toEqual([{ action: "switch", on: false }]));
  await vi.waitFor(() => expect(view.element.querySelector("button:disabled")).toBeNull());
  press("Closed");
  await vi.waitFor(() => expect(sent().at(-1)).toEqual({ action: "registration", mode: "closed" }));
});

it("leaves registered players behind only after a second, separate press", async () => {
  view.element.querySelector<HTMLInputElement>('input[type="date"]')!.value = "2030-02-01";
  view.element.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(view.element.querySelector('[role="alert"]')?.textContent).toBe("They must register again."));
  expect(sent()).toHaveLength(1);
  press("Start a new season without them");
  await vi.waitFor(() => expect(sent().at(-1)).toMatchObject({ action: "schedule", newSeason: true, startsAt: utcSeconds("2030-02-01", "00:00") }));
});

it("shows a pinned test server and a failing world", async () => {
  route.mockResolvedValue({ error: 0, ...panel({ pinned: true, phase: "battle", problems: [{ world: 2, since: START, message: "bad seat" }] }) });
  await view.refresh();
  expect(view.element.textContent).toContain("DOMINION_START_UTC");
  expect(view.element.textContent).toContain("World 2 has been failing");
  expect([...view.element.querySelectorAll("button")].every((b) => b.disabled)).toBe(true);
  expect(seasonWords(panel({ enabled: false }))).toContain("Off. Players see nothing.");
});
