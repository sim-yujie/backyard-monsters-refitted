// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { EverydayWastelandView, type EverydayPanel } from "./everydayWasteland";

const panel = (on: boolean): EverydayPanel => ({ on, updatedAt: null, updatedBy: null });
const setup = async (change = vi.fn(async (on: boolean) => panel(on) as never)) => {
  const say = vi.fn();
  const view = new EverydayWastelandView({ say, calls: { fetch: async () => panel(false) as never, change } });
  await view.refresh();
  const button = (value: string) => view.element.querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!;
  return { view, change, say, button };
};

describe("the everyday Frozen Wasteland's switch", () => {
  it("shows off, and turns on", async () => {
    const { view, change, button } = await setup();
    expect(button("off").getAttribute("aria-pressed")).toBe("true");
    expect(view.element.textContent).toContain("Off. Nothing of it shows or starts.");
    button("on").click();
    await vi.waitFor(() => expect(button("on").getAttribute("aria-pressed")).toBe("true"));
    expect(change).toHaveBeenCalledWith(true);
  });

  it("stays as it was when the server refuses", async () => {
    const { say, button } = await setup(vi.fn(async () => Promise.reject(new Error("no"))));
    button("on").click();
    await vi.waitFor(() => expect(say).toHaveBeenCalled());
    expect(button("off").getAttribute("aria-pressed")).toBe("true");
  });
});
