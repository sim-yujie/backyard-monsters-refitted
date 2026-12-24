// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { PepeEmojisView, type PepePanel } from "./pepeEmojis";

const setup = async (count: number) => {
  const panel = (on: boolean): PepePanel => ({ on, count, updatedAt: null, updatedBy: null });
  const change = vi.fn(async (on: boolean) => panel(on) as never);
  const say = vi.fn();
  const view = new PepeEmojisView({ say, calls: { fetch: async () => panel(false) as never, change } });
  await view.refresh();
  const button = (value: string) => view.element.querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!;
  return { view, change, say, button };
};

describe("the Pepe switch", () => {
  it("cannot be turned on while the game has no Pepe pictures", async () => {
    const { view, button } = await setup(0);
    expect(button("on").disabled).toBe(true);
    expect(view.element.textContent).toContain("nothing to switch on");
  });

  it("switches the set on", async () => {
    const { change, button } = await setup(12);
    button("on").click();
    await vi.waitFor(() => expect(button("on").getAttribute("aria-pressed")).toBe("true"));
    expect(change).toHaveBeenCalledWith(true);
  });
});
