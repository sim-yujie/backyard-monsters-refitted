// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost:5304/"}
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SceneContext } from "../SceneManager";
import { VanillaMr3Scene, vanillaMr3Enabled, wantsVanillaMr3 } from "./VanillaMr3Scene";

const context = () => ({
  setRenderGate: vi.fn(),
  overlay: { content: document.body },
}) as unknown as SceneContext;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  history.replaceState(null, "", "/");
  document.body.replaceChildren();
});

describe("local vanilla MR3", () => {
  it("requires both opt-ins and stays disabled in a production build", () => {
    history.replaceState(null, "", "/?mr3=1");
    vi.stubEnv("VITE_VANILLA_MR3", "");
    expect(wantsVanillaMr3()).toBe(false);
    expect(() => new VanillaMr3Scene().enter(context())).toThrow("disabled");
    vi.stubEnv("VITE_VANILLA_MR3", "1");
    expect(wantsVanillaMr3()).toBe(true);
    history.replaceState(null, "", "/");
    expect(wantsVanillaMr3()).toBe(false);
    vi.stubEnv("DEV", false);
    expect(vanillaMr3Enabled()).toBe(false);
  });

  it.each([["", "/"], ["&qa=1", "/?qa"]])("keeps an isolated origin and discards other parameters %s", (flag, path) => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_VANILLA_MR3", "1");
    history.replaceState(null, "", "/?mr3=1&token=do-not-forward&src=https://example.org" + flag);
    const scene = new VanillaMr3Scene();
    scene.enter(context());
    const frame = document.querySelector("iframe")!;
    expect(frame.src).toBe("http://localhost:5303" + path);
    expect(frame.referrerPolicy).toBe("no-referrer");
    const signal = (origin: string, source: Window | null) =>
      window.dispatchEvent(new MessageEvent("message", { origin, data: "mr3-ready", source }));
    signal("https://example.org", frame.contentWindow);
    signal("http://localhost:5303", window);
    expect(document.body.textContent).toContain("Starting");
    vi.advanceTimersByTime(16_000);
    expect(document.body.textContent).toContain("not responded");
    signal("http://localhost:5303", frame.contentWindow);
    expect(document.body.textContent).toContain("Separate test yard");
    scene.exit();
    expect(document.querySelector("iframe")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
