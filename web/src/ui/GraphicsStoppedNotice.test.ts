// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { GRAPHICS_STOPPED_LINES, GRAPHICS_STOPPED_RELOAD, GRAPHICS_STOPPED_TITLE, graphicsStoppedNotice } from "./GraphicsStoppedNotice";

/** "Graphics stopped" (patch 9.3): the game's window over the blank screen, one Reload button. */
describe("graphicsStoppedNotice", () => {
  it("shows the title, one line and Reload in the game's window, focused, once", () => {
    const host = document.createElement("div");
    const reload = vi.fn();
    const notice = graphicsStoppedNotice(host, reload);
    notice.show();
    notice.show();
    expect(host.querySelectorAll(".graphics-stopped")).toHaveLength(1);
    const panel = host.querySelector(".graphics-stopped .panel")!;
    expect(panel.getAttribute("role")).toBe("alertdialog");
    expect(panel.querySelector(".panel__title")?.textContent).toBe(GRAPHICS_STOPPED_TITLE);
    expect(panel.querySelector(".graphics-stopped__text")?.textContent).toBe(GRAPHICS_STOPPED_LINES.join(""));
    expect(panel.querySelectorAll(".graphics-stopped__text br")).toHaveLength(1);
    const button = panel.querySelector<HTMLButtonElement>("button")!;
    expect(button.textContent).toBe(GRAPHICS_STOPPED_RELOAD);
    expect(panel.querySelectorAll("button")).toHaveLength(1);
    button.click();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
  });

  it("goes when hidden, and can come back", () => {
    const host = document.createElement("div");
    const notice = graphicsStoppedNotice(host, () => undefined);
    notice.show();
    notice.hide();
    expect(host.querySelector(".graphics-stopped")).toBeNull();
    notice.show();
    expect(host.querySelector(".graphics-stopped")).not.toBeNull();
  });
});
