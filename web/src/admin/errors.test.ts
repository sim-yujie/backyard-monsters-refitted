// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import fixture from "../../test/fixtures/admin-dashboard.json";
import { ErrorsView } from "./errors";

/**
 * The owner's errors page shows who hit each error (name, account number,
 * address) and marks errors from code that is not the game's (owner 3 Nov 2026).
 */
describe("the errors page", () => {
  const show = async (groups: unknown[]) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...fixture.errors, groups })),
    );
    const view = new ErrorsView(() => {});
    await view.refresh();
    return view.element;
  };
  /** The addresses the page asked for. */
  const asked = () =>
    (vi.mocked(fetch).mock.calls as unknown as [string][]).map(([url]) => new URL(String(url), "http://x.test"));

  beforeEach(() => {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "t", userId: 2505 }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("puts the grouped list first, with count, source and last seen, and folds the charts below", async () => {
    const page = await show(fixture.errors.groups);
    const list = page.querySelector(".rows")!;
    const charts = page.querySelector<HTMLDetailsElement>("details.error-charts")!;
    expect(charts.open).toBe(false);
    expect(list.compareDocumentPosition(charts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const first = list.querySelector(".error-row summary")!;
    expect(first.querySelector(".row-count")?.textContent).toMatch(/×$/);
    expect(first.querySelector(".row-meta")?.textContent).toMatch(/^(Browser|Server) · last seen /);
  });

  it("lists each sender's name, account number and address", async () => {
    const page = await show(fixture.errors.groups);
    const who = page.querySelector(".reporters")!;
    const lines = [...who.children].map((line) => line.textContent ?? "");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Alice #3 · 203.0.113.7");
    expect(lines[1]).toContain("Signed out · 198.51.100.2");
    expect(page.textContent).not.toContain("Third-party");
  });

  it("marks an error from someone else's code as third-party, and still lists it", async () => {
    const [group] = fixture.errors.groups;
    const page = await show([
      {
        ...group,
        message: "TypeError: Cannot redefine property: ethereum",
        reporters: [],
        thirdParty: true,
      },
    ]);
    expect(page.querySelector(".row-title")?.textContent).toBe(
      "Third-party TypeError: Cannot redefine property: ethereum",
    );
    // No senders kept (an older error): the account numbers as before.
    expect(page.textContent).toContain("#3, #7, #8");
  });

  it("opens on Needs action, counts each list, and keeps Noise one click away (owner, 17 Dec 2026)", async () => {
    const page = await show(fixture.errors.groups);
    expect(asked()[0]!.searchParams.get("bucket")).toBe("action");
    const lists = page.querySelector('[aria-label="Which list"]')!;
    const buttons = [...lists.querySelectorAll<HTMLButtonElement>(".seg")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Needs action 3", "Watch 3", "Noise 1"]);
    expect(buttons[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(page.querySelector(".bucket-note")?.textContent).toContain("the only ones counted");
    expect(page.querySelector(".note")?.textContent).toContain("Needs action: 3 groups (49 times)");

    buttons[2]!.click();
    await vi.waitFor(() => expect(asked()).toHaveLength(2));
    expect(asked()[1]!.searchParams.get("bucket")).toBe("noise");
  });

  it("marks a graphics fallback as info, and lists a folded group's versions with their totals", async () => {
    const [group] = fixture.errors.groups;
    const page = await show([
      {
        ...group,
        bucket: "watch",
        level: "info",
        why: "Info, not an error: the game switched to simpler graphics, or the player's browser has graphics off",
        message: "Graphics: map on plain tiles here, its loading failed at Low too",
        place: "",
        stack: "",
        count: 539,
        kinds: 19,
        versionCount: 23,
        versions: [
          { message: "Graphics: map on plain tiles here, its loading failed at Low too: Map Room 2 | gpu ANGLE (Imagination Technologies, PowerVR Rogue GE8320)", place: "", count: 124, lastSeen: group!.lastSeen },
          { message: "Graphics: map on plain tiles here, its loading failed at Low too: Map Room 2 | gpu Apple GPU", place: "", count: 61, lastSeen: group!.lastSeen },
        ],
      },
    ]);
    expect(page.querySelector(".row-title")?.textContent).toBe("Info Graphics: map on plain tiles here, its loading failed at Low too");
    expect(page.querySelector(".row-meta")?.textContent).toContain("23 versions");
    const versions = page.querySelector(".error-versions")!;
    expect(versions.querySelector("strong")?.textContent).toBe("23 versions folded together");
    expect([...versions.querySelectorAll("li .row-count")].map((n) => n.textContent)).toEqual(["124×", "61×"]);
    expect(versions.textContent).toContain("and 21 more versions");
    expect(page.textContent).toContain("Why here");
  });

  it("an older server's list (no lists, no folding) still shows", async () => {
    const [group] = fixture.errors.groups;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: 0, groups: [{ ...group, bucket: undefined, versions: undefined, versionCount: undefined }], totals: fixture.errors.totals })),
    );
    const view = new ErrorsView(() => {});
    await view.refresh();
    expect(view.element.querySelectorAll(".error-row")).toHaveLength(1);
    expect(view.element.querySelector('[aria-label="Which list"]')?.textContent).toBe("Needs actionWatchNoise");
    expect(view.element.querySelector(".error-versions")).toBeNull();
  });
});
