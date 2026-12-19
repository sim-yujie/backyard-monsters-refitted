// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Blueprint } from "@/api/blueprints";
import { BlueprintsPanel, type BlueprintsPanelActions } from "./BlueprintsPanel";

/** The Blueprints window (beta 12): paste, the list of the last 5, the layer's controls, Share and Copy. */

const blueprint = (code: string, name: string, sharer = "yardtester"): Blueprint => ({
  code,
  name,
  sharer,
  kind: "main",
  expansion: 2,
  traps: false,
  nodes: [{ t: 14, x: 0, y: 0 }],
  created: "2026-12-18T00:00:00.000Z",
});

const mount = () => {
  const actions: BlueprintsPanelActions = {
    onPaste: vi.fn(),
    onPick: vi.fn(),
    onRemove: vi.fn(),
    onLayerVisible: vi.fn(),
    onFade: vi.fn(),
    onShare: vi.fn(),
    onCopy: vi.fn(),
    onClose: vi.fn(),
  };
  const panel = new BlueprintsPanel(actions).mount(document.body);
  const q = <T extends HTMLElement>(selector: string) => panel.element.querySelector<T>(selector)!;
  const qa = <T extends HTMLElement>(selector: string) => [...panel.element.querySelectorAll<T>(selector)];
  return { panel, actions, q, qa };
};

const visible = (element: HTMLElement | null): boolean => {
  for (let node = element; node; node = node.parentElement) if (node.hidden) return false;
  return element !== null;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("BlueprintsPanel", () => {
  it("is a junkyard-kit window with a close button and two tabs, Received first", () => {
    const { panel, q, qa } = mount();
    expect(panel.element.classList.contains("kit")).toBe(true);
    expect(panel.element.classList.contains("win-blueprints")).toBe(true);
    expect(q('[aria-label^="Close"]')).not.toBeNull();
    expect(qa('[role="tab"]').map((tab) => tab.textContent)).toEqual(["Received", "Share"]);
    expect(visible(q(".planner-bp__code-input"))).toBe(true);
    expect(visible(q(".planner-bp__name"))).toBe(false);
    qa<HTMLButtonElement>('[role="tab"]')[1]!.click();
    expect(panel.tab).toBe("share");
    expect(visible(q(".planner-bp__name"))).toBe(true);
  });

  it("lists the pasted blueprints with the sharer's name; the shown one says so", () => {
    const { panel, actions, q, qa } = mount();
    expect(q(".planner-bp__empty").textContent).toContain("No blueprints yet");
    panel.setReceived([blueprint("BP-AAAAA", "Ring base"), blueprint("BP-BBBBB", "Spiral", "bob")], "BP-BBBBB");
    const rows = qa(".planner-bp__row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Ring base");
    expect(rows[0]!.textContent).toContain("by yardtester");
    expect(rows[1]!.classList.contains("planner-bp__row--on")).toBe(true);
    expect(rows[1]!.textContent).toContain("Shown");
    // Words for a screen reader: on screen the orange rim says it, never a pill.
    expect(rows[1]!.querySelector(".planner-bp__shown")?.classList.contains("u-visually-hidden")).toBe(true);
    expect(rows[0]!.textContent).not.toContain("Shown");
    expect(visible(q(".planner-bp__empty"))).toBe(false);

    rows[0]!.querySelector<HTMLButtonElement>(".planner-bp__pick")!.click();
    expect(actions.onPick).toHaveBeenCalledWith("BP-AAAAA");
    const remove = rows[1]!.querySelector<HTMLButtonElement>(".planner-bp__remove")!;
    expect(remove.getAttribute("aria-label")).toBe("Remove Spiral");
    remove.click();
    expect(actions.onRemove).toHaveBeenCalledWith("BP-BBBBB");
  });

  it("pastes what is typed, and says so plainly when nothing is", () => {
    const { panel, actions, q } = mount();
    q<HTMLButtonElement>(".planner-bp__open").click();
    expect(actions.onPaste).not.toHaveBeenCalled();
    expect(visible(q(".planner-bp__page--received .planner-bp__note--bad"))).toBe(true);
    q<HTMLInputElement>(".planner-bp__code-input").value = " bp-7kq2x ";
    q<HTMLButtonElement>(".planner-bp__open").click();
    expect(actions.onPaste).toHaveBeenCalledWith("bp-7kq2x");
    panel.setPasteNote("No blueprint has that code.");
    expect(q(".planner-bp__page--received .planner-bp__note--bad").textContent).toBe("No blueprint has that code.");
    panel.clearCode();
    expect(q<HTMLInputElement>(".planner-bp__code-input").value).toBe("");
  });

  it("shows the layer's switch and fade only while a blueprint is shown, and the bigger-yard note", () => {
    const { panel, actions, q } = mount();
    expect(visible(q(".planner-bp__layer"))).toBe(false);
    panel.setLayer({ visible: true, fade: 50, bigger: false });
    expect(visible(q(".planner-bp__layer"))).toBe(true);
    expect(visible(q(".planner-bp__note--bigger"))).toBe(false);
    expect(q(".planner-bp__fade-value").textContent).toBe("50%");
    const fade = q<HTMLInputElement>(".planner-bp__fade");
    expect([fade.min, fade.max]).toEqual(["20", "80"]);
    fade.value = "30";
    fade.dispatchEvent(new Event("input"));
    expect(actions.onFade).toHaveBeenCalledWith(30);
    expect(q(".planner-bp__fade-value").textContent).toBe("30%");

    const [on, off] = [...panel.element.querySelectorAll<HTMLButtonElement>(".planner-bp__seg-btn")];
    expect(on!.getAttribute("aria-pressed")).toBe("true");
    off!.click();
    expect(actions.onLayerVisible).toHaveBeenCalledWith(false);

    panel.setLayer({ visible: false, fade: 30, bigger: true });
    expect(fade.disabled).toBe(true);
    expect(visible(q(".planner-bp__note--bigger"))).toBe(true);
    expect(q(".planner-bp__note--bigger").textContent).toBe("Made for a bigger yard");
    panel.setLayer(null);
    expect(visible(q(".planner-bp__layer"))).toBe(false);
  });

  it("shares with the typed name and the trap choice, then shows the code with Copy", () => {
    const { panel, actions, q } = mount();
    panel.selectTab("share");
    q<HTMLButtonElement>(".planner-bp__share").click();
    expect(actions.onShare).not.toHaveBeenCalled();
    expect(q(".planner-bp__page--share .planner-bp__note--bad").textContent).toBe("Give your blueprint a name.");

    q<HTMLInputElement>(".planner-bp__name").value = "Ring base";
    q<HTMLButtonElement>(".planner-bp__share").click();
    expect(actions.onShare).toHaveBeenLastCalledWith("Ring base", false);
    q<HTMLInputElement>(".planner-bp__traps").checked = true;
    q<HTMLButtonElement>(".planner-bp__share").click();
    expect(actions.onShare).toHaveBeenLastCalledWith("Ring base", true);
    expect(q<HTMLInputElement>(".planner-bp__name").maxLength).toBe(20);

    expect(visible(q(".planner-bp__made"))).toBe(false);
    panel.setShared("BP-7KQ2X");
    expect(visible(q(".planner-bp__made"))).toBe(true);
    expect(q(".planner-bp__code").textContent).toBe("BP-7KQ2X");
    q<HTMLButtonElement>(".planner-bp__copy").click();
    expect(actions.onCopy).toHaveBeenCalledWith("BP-7KQ2X");
    panel.showCopied();
    expect(q(".planner-bp__copy").textContent).toBe("Copied");
  });
});
