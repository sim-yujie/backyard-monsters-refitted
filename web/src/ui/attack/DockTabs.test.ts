// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTarget, tutTarget, TutTarget } from "@/game/guide/targets";
import { DockTabs } from "./DockTabs";

/** The attack dock's tab row (owner, 18 Nov 2026, proposal A). */
describe("DockTabs", () => {
  let phone = false;
  afterEach(() => {
    phone = false;
    document.body.replaceChildren();
  });

  const make = () => {
    const dock = document.createElement("div");
    dock.className = "attack-dock";
    const body = document.createElement("div");
    body.className = "attack-dock__body";
    const onChange = vi.fn();
    const tabs = new DockTabs({ dock, sheet: () => phone, onChange });
    dock.append(tabs.element, body);
    document.body.append(dock);
    return { dock, body, tabs, onChange };
  };
  const names = (tabs: DockTabs): string[] => [...tabs.element.children].map((tab) => tab.textContent ?? "");

  it("stays hidden with no tabs, so a replay's dock keeps its plain handle", () => {
    const { dock, tabs } = make();
    expect(tabs.element.hidden).toBe(true);
    expect(dock.classList.contains("attack-dock--tabs")).toBe(false);
    expect(dock.dataset["tab"]).toBeUndefined();
  });

  it("orders the tabs Army, Catapult, Siege whatever order they are added in, and shows the Army first", () => {
    const { dock, tabs } = make();
    tabs.add("siege", { label: "Decoy" });
    tabs.add("army", { label: "Army" });
    tabs.add("catapult", { label: "Catapult" });
    expect(names(tabs)).toEqual(["Army", "Catapult", "Decoy"]);
    expect(tabs.element.hidden).toBe(false);
    expect(dock.classList.contains("attack-dock--tabs")).toBe(true);
    // The first tab added is up until another is picked; it was the siege's, so pick the Army.
    tabs.show("army");
    expect(dock.dataset["tab"]).toBe("army");
  });

  it("tags windows for their tab", () => {
    const { tabs, body } = make();
    const panel = body.appendChild(document.createElement("section"));
    tabs.claim("catapult", panel);
    expect(panel.dataset["dockTab"]).toBe("catapult");
  });

  it("on the sheet: a tab opens it there, the open tab closes it, the handle state follows", () => {
    phone = true;
    const { dock, tabs, onChange } = make();
    tabs.add("army", { label: "Army" });
    const onShow = vi.fn();
    tabs.add("catapult", { label: "Catapult", onShow });
    expect(tabs.showing()).toBe(false);
    tabs.press("catapult");
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(tabs.isOpen()).toBe(true);
    expect(dock.classList.contains("attack-dock--open")).toBe(true);
    expect(dock.dataset["tab"]).toBe("catapult");
    tabs.press("catapult");
    expect(tabs.isOpen()).toBe(false);
    expect(dock.classList.contains("attack-dock--open")).toBe(false);
    // Closed, no tab reads as up.
    expect([...tabs.element.children].map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "false"]);
    expect(onChange).toHaveBeenCalled();
  });

  it("on the column: B toggles between the Catapult and the Army; on the sheet it closes", () => {
    const { dock, tabs } = make();
    tabs.add("army", { label: "Army" });
    tabs.add("catapult", { label: "Catapult" });
    tabs.key("catapult");
    expect(dock.dataset["tab"]).toBe("catapult");
    tabs.key("catapult");
    expect(dock.dataset["tab"]).toBe("army");
    phone = true;
    tabs.key("catapult");
    expect(tabs.isOpen()).toBe(true);
    tabs.key("catapult");
    expect(tabs.isOpen()).toBe(false);
  });

  it("starts a newly picked tab at the top of its list", () => {
    const { body, tabs } = make();
    tabs.add("army", { label: "Army" });
    tabs.add("catapult", { label: "Catapult" });
    const window = body.appendChild(document.createElement("section"));
    const list = window.appendChild(document.createElement("div"));
    list.className = "panel__body";
    tabs.claim("catapult", window);
    body.scrollTop = 120;
    list.scrollTop = 80;
    tabs.show("catapult");
    expect(body.scrollTop).toBe(0);
    expect(list.scrollTop).toBe(0);
  });

  it("drops a removed tab and falls back to the Army", () => {
    const { dock, tabs } = make();
    tabs.add("army", { label: "Army" });
    const catapult = tabs.add("catapult", { label: "Catapult" });
    tabs.show("catapult");
    catapult.remove();
    expect(names(tabs)).toEqual(["Army"]);
    expect(dock.dataset["tab"]).toBe("army");
  });
  it("points Bob at the tab while its window is out of sight (the practice attack's Fill all on a phone)", () => {
    // tutorial-mobile, 13 Dec 2026: on an upright phone the sheet starts closed, Fill all was
    // nowhere to be found, and Bob's blocker covered the whole screen, the Army tab included.
    phone = true;
    const { tabs, body } = make();
    const panel = body.appendChild(document.createElement("section"));
    const fillAll = panel.appendChild(tutTarget(document.createElement("button"), TutTarget.FILL_ALL));
    tabs.claim("army", panel);
    const tab = tabs.add("army", { label: "Army" }).button;
    const box = (element: HTMLElement, width: number, height: number): void => {
      vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
        left: 10, top: 800, right: 10 + width, bottom: 800 + height, width, height, x: 10, y: 800,
        toJSON: () => ({}),
      } as DOMRect);
    };
    // Sheet closed: the window has no size (display: none); the tab is in sight.
    box(fillAll, 0, 0);
    box(tab, 180, 44);
    expect(findTarget(TutTarget.FILL_ALL)?.element).toBe(tab);
    // Sheet open: Fill all itself.
    box(fillAll, 120, 40);
    expect(findTarget(TutTarget.FILL_ALL)?.element).toBe(fillAll);
  });
});
