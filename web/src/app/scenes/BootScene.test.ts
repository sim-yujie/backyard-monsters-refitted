// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/api/http";
import type { SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { BootScene, NO_ANSWER_TEXT, RETRY_EVERY_MS, RETRY_FOR_MS, RETRYING_TEXT } from "./BootScene";

const { loginWithToken, logout } = vi.hoisted(() => ({ loginWithToken: vi.fn(), logout: vi.fn() }));
vi.mock("@/api/auth", () => ({
  loginWithToken,
  logout,
  pauseSession: vi.fn(),
  restoreStoredSession: () => ({ token: "tok", userId: 7, username: "a", picSquare: null, sessionType: "game" }),
}));

const down = () => new ApiError("Server problem.", { status: 502 });
const refused = () => new ApiError("Could not authenticate with user token", { status: 401 });

describe("BootScene: a reload with a saved sign-in", () => {
  let scene: BootScene;
  const goTo = vi.fn();
  const words = () => document.querySelector(".boot-status")?.textContent;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    document.body.replaceChildren();
    scene = new BootScene();
  });
  afterEach(() => {
    scene.exit();
    vi.useRealTimers();
  });
  const enter = () => scene.enter({ overlay: { content: document.body }, goTo } as unknown as SceneContext);

  it("keeps the sign-in while the server restarts, and goes in once it answers", async () => {
    loginWithToken.mockRejectedValueOnce(new NetworkError("no", null)).mockRejectedValueOnce(down()).mockResolvedValue({});
    await enter();
    expect(words()).toBe(RETRYING_TEXT);
    expect(goTo).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * RETRY_EVERY_MS);
    expect(loginWithToken).toHaveBeenCalledTimes(3);
    expect(goTo).toHaveBeenCalledExactlyOnceWith(SceneName.YARD);
    expect(logout).not.toHaveBeenCalled();
  });

  it("offers Try again after a minute, still signed in", async () => {
    loginWithToken.mockRejectedValue(down());
    await enter();
    await vi.advanceTimersByTimeAsync(RETRY_FOR_MS + RETRY_EVERY_MS);
    expect(words()).toBe(NO_ANSWER_TEXT);
    expect(logout).not.toHaveBeenCalled();
    loginWithToken.mockResolvedValue({});
    document.querySelector<HTMLButtonElement>(".boot-window__actions button")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(goTo).toHaveBeenCalledExactlyOnceWith(SceneName.YARD);
  });

  it("still signs out when the server refuses the sign-in", async () => {
    loginWithToken.mockRejectedValue(refused());
    await enter();
    expect(logout).toHaveBeenCalledOnce();
    expect(goTo).toHaveBeenCalledExactlyOnceWith(SceneName.LOGIN);
  });

  it("stops trying once the screen is left", async () => {
    loginWithToken.mockRejectedValue(down());
    await enter();
    scene.exit();
    await vi.advanceTimersByTimeAsync(RETRY_FOR_MS);
    expect(loginWithToken).toHaveBeenCalledOnce();
  });
});
