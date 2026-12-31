// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ApiError, NetworkError, setAuthToken } from "@/api/http";
import type { AttackSavePayload, BaseLoadResponse, BaseSaveResponse } from "@/api/types";
import { AttackPresentation } from "@/game/attack/attackPresentation";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { DECLARE_WAR_COUNTDOWN_SECONDS } from "@/game/combat/rules";
import { Notices } from "@/ui/maproom/Notices";
import {
  CALLED_OFF,
  END_PANEL_MAX_WAIT_MS,
  LANDED_WITHOUT_YOU,
  PENDING_GAVE_UP,
  PENDING_MESSAGE,
  PENDING_RESEND_MESSAGE,
  REPLAY_MISMATCH_MESSAGE,
  REPLAY_MISMATCH_SETTLES,
  REPLAY_RESEND_DELAY_MS,
  RESEND_WAITS_MS,
  saveWindowSeconds,
  WINDOW_MARGIN_SECONDS,
  createEndPlugin,
  creditedOf,
  describeSaveFailure,
} from "./end";

/**
 * The end plugin's promises (`docs/design/attack-flow.md` §F6, §F7, §4.7,
 * §7 Q2): one save per attack, the panel through saving → saved or failed,
 * Retry after a failure and never after a success, and the window warning
 * on the wall clock.
 */

const towerYard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const targetOf = (): AttackTarget => ({
  baseid: "3502",
  kind: "wild",
  cell: { col: 241, row: 208 },
  name: "Kozu",
  roster: { monsters: { C1: 3 }, levels: {}, champions: [], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
  load: towerYard(),
});

/** Only what the end plugin reads; the rest of the mounts is never touched. */
const mountsFor = (
  session: AttackSession,
  modal: HTMLElement,
  notices: Notices,
  goToMap: () => void,
  presentation = new AttackPresentation(),
  creditLoot: (credited: unknown) => void = () => {},
) =>
  // As the scene mounts it from the map: the attack load is on the session's target alone.
  ({ session, target: { ...session.target, load: undefined }, modal, notices, goToMap, presentation, creditLoot }) as unknown as AttackMounts;

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("the end plugin", () => {
  let clock = 0;
  let modal: HTMLElement;
  let notices: Notices;
  let goToMap: Mock;
  let creditLoot: Mock;
  let tellLeft: Mock;
  let session: AttackSession;
  let teardown: (() => void) | void;

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1_000_000;
    modal = document.createElement("div");
    document.body.append(modal);
    notices = new Notices().mount(document.body);
    goToMap = vi.fn();
    creditLoot = vi.fn();
    tellLeft = vi.fn(async () => {});
    session = new AttackSession({ target: targetOf(), seed: 1 });
    session.start();
  });

  afterEach(() => {
    teardown?.();
    notices.destroy();
    modal.remove();
    vi.useRealTimers();
  });

  const savedOk = async (_payload?: AttackSavePayload, _token?: string | null): Promise<BaseSaveResponse> => ({ error: 0, basesaveid: 1 }) as BaseSaveResponse;

  const mount = (
    save: (payload: AttackSavePayload) => Promise<BaseSaveResponse>,
    saveOnLeave: (payload: AttackSavePayload, token: string | null) => Promise<BaseSaveResponse> = vi.fn(savedOk),
    presentation = new AttackPresentation(),
  ) => {
    teardown = createEndPlugin({ save, saveOnLeave, tellLeft, now: () => clock })(
      mountsFor(session, modal, notices, goToMap, presentation, creditLoot),
    );
  };

  /** The player's first action: a one-Pokey drop, so the end is worth saving (#79). */
  const act = (): void => {
    session.appendFling({ x: -100, y: -100, monsters: { C1: 1 } });
  };

  it("does not save an attack the player never touched, and lets them return at once (#79)", () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1 }) as BaseSaveResponse,
    );
    mount(save);
    session.retreat();
    expect(save).not.toHaveBeenCalled();
    // The server is told at once, so the yard is free (owner, 28 Dec 2026).
    expect(tellLeft).toHaveBeenCalledTimes(1);
    expect(tellLeft.mock.calls[0]![0]).toBe(session.target);
    const status = modal.querySelector(".attack-end__status")!;
    expect(status.textContent).toBe("Nothing was sent, so there was nothing to save.");
    expect(status.classList.contains("attack-end__status--unsent")).toBe(true);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    expect(modal.querySelector<HTMLElement>(".attack-end__leave")!.hidden).toBe(true);
    const back = modal.querySelector<HTMLButtonElement>(".attack-end__return")!;
    expect(back.disabled).toBe(false);
    back.click();
    expect(goToMap).toHaveBeenCalledTimes(1);
    teardown?.();
    teardown = undefined;
    expect(modal.children).toHaveLength(0);
  });

  it("shows the loot the server says it banked (#166)", async () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1, lootcredited: { r1: 7, r2: 0, r3: 0, r4: 0 } }) as BaseSaveResponse,
    );
    act();
    mount(save);
    session.retreat();
    await flush();
    const items = [...modal.querySelectorAll<HTMLElement>(".attack-end__loot-item")];
    expect(items.map((item) => item.querySelector(".res-amount__value")?.textContent)).toEqual(["+7", "0", "0", "0"]);
  });

  it("shows a late Map Room 2 save the server answers as already saved as a saved result, its banked loot shown (patch 10.2)", async () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1, alreadysaved: 1, lootcredited: { r1: 31, r2: 0, r3: 0, r4: 0 } }) as BaseSaveResponse,
    );
    act();
    mount(save);
    session.retreat();
    await flush();
    const status = modal.querySelector(".attack-end__status")!;
    expect(status.textContent).toBe("Result saved.");
    expect(status.textContent).not.toMatch(/no longer yours|permission/);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    const items = [...modal.querySelectorAll<HTMLElement>(".attack-end__loot-item")];
    expect(items.map((item) => item.querySelector(".res-amount__value")?.textContent)).toEqual(["+31", "0", "0", "0"]);
  });

  it("says the Repeat plan was not saved when the camp was already damaged (patch 8.2)", async () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1, repeatplan: "camp-damaged" }) as BaseSaveResponse,
    );
    act();
    mount(save);
    session.retreat();
    await flush();
    const status = modal.querySelector(".attack-end__status")!;
    expect(status.querySelector("span")!.textContent).toBe("Result saved.");
    const warn = status.querySelector<HTMLElement>(".attack-end__status-warn")!;
    expect(warn.hidden).toBe(false);
    // No camp level on this target: the camp to try instead is named by its tribe.
    expect(warn.textContent).toBe(
      "Repeat plan not saved: camp was damaged (heals in 12 h). Attack a full-health Kozu camp.",
    );
    expect(status.classList.contains("attack-end__status--warned")).toBe(true);
  });

  describe("why no Repeat plan was saved (patch 8.3)", () => {
    const champion = { t: 1, hp: 100, l: 1, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 };
    const campOf = (): AttackTarget => ({
      ...targetOf(),
      campLevel: 35,
      roster: { ...targetOf().roster, champions: [champion], catapultLevel: 4 },
    });
    const warnText = (): string | null => {
      const warn = modal.querySelector<HTMLElement>(".attack-end__status-warn")!;
      return warn.hidden ? null : warn.textContent;
    };
    const landed = async (response: Partial<BaseSaveResponse> = {}): Promise<void> => {
      mount(vi.fn(async () => ({ error: 0, basesaveid: 1, ...response }) as BaseSaveResponse));
      session.retreat();
      await flush();
    };

    beforeEach(() => {
      session = new AttackSession({ target: campOf(), seed: 1 });
      session.start();
    });

    it("names the camp's level on a damaged camp", async () => {
      act();
      await landed({ repeatplan: "camp-damaged" });
      expect(warnText()).toBe(
        "Repeat plan not saved: camp was damaged (heals in 12 h). Attack a full-health Lv 35 Kozu camp.",
      );
    });

    it("says bombs alone won't save on a camp bombed with nothing flung", async () => {
      session.appendBomb({ x: -100, y: -100, id: "tw0" });
      await landed();
      expect(modal.querySelector(".attack-end__status span")!.textContent).toBe("Result saved.");
      expect(warnText()).toBe("Repeat plan not saved: bombs alone won't save. Send monsters too on a full-health camp.");
    });

    it("says nothing when a monster was flung with the bombs", async () => {
      session.appendBomb({ x: -100, y: -100, id: "tw0" });
      act();
      await landed();
      expect(warnText()).toBeNull();
      expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
    });

    it("a champion-only attack is not bombs alone: the server keeps a plan from it", async () => {
      session.appendBomb({ x: -100, y: -100, id: "tw0" });
      session.appendFling({ x: -100, y: -100, monsters: {}, champion: { t: 1, l: 1 } });
      await landed();
      expect(warnText()).toBeNull();
    });

    it("a Map Room 1 tribe bombed alone says nothing: it keeps no Repeat plan", async () => {
      session = new AttackSession({ target: { ...campOf(), baseid: "2", mapversion: 1 }, seed: 1 });
      session.start();
      session.appendBomb({ x: -100, y: -100, id: "tw0" });
      await landed();
      expect(warnText()).toBeNull();
    });
  });

  it("puts the banked loot on the HUD once, as the panel shows the landed save (#168)", async () => {
    const banked = { r1: 1_200, r2: 0, r3: 300, r4: 0 };
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1, lootcredited: banked }) as BaseSaveResponse,
    );
    const presentation = new AttackPresentation();
    let falling = true;
    presentation.hold(() => falling);
    act();
    mount(save, undefined, presentation);
    session.retreat();
    await flush();
    // Saved, but the bomb is still falling and the panel is not up: the HUD waits.
    expect(creditLoot).not.toHaveBeenCalled();
    falling = false;
    vi.advanceTimersByTime(100);
    expect(modal.querySelector(".attack-end")).not.toBeNull();
    expect(creditLoot).toHaveBeenCalledExactlyOnceWith(banked);
    session.setSpeed(2);
    expect(creditLoot).toHaveBeenCalledOnce();
  });

  it("leaves the HUD alone when the save does not say what it banked, or fails (#168)", async () => {
    act();
    mount(vi.fn(savedOk));
    session.retreat();
    await flush();
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
    expect(creditLoot).not.toHaveBeenCalled();
  });

  it("saves as before once the player has dropped something (#79)", () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1 }) as BaseSaveResponse,
    );
    mount(save);
    act();
    session.retreat();
    expect(save).toHaveBeenCalledTimes(1);
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Saving the result…");
  });

  it("sends the save once when the attack ends, shows the panel, then lets the player return", async () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1, protected: 0 }) as BaseSaveResponse,
    );
    mount(save);
    expect(modal.querySelector(".attack-end")).toBeNull();
    expect(save).not.toHaveBeenCalled();

    act();
    session.retreat();
    expect(save).toHaveBeenCalledTimes(1);
    const payload = save.mock.calls[0]![0]!;
    expect(payload).toMatchObject({ baseid: "3502", basesaveid: 1, attackid: 77, over: true });
    expect(payload.flinglog).toEqual(session.flingLog());
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Saving the result…");

    await flush();
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
    const back = modal.querySelector<HTMLButtonElement>(".attack-end__return")!;
    expect(back.disabled).toBe(false);
    back.click();
    expect(goToMap).toHaveBeenCalledTimes(1);

    // More session notifications after the end do not send again.
    session.setSpeed(2);
    session.setUnusedTools(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("saves at once but holds the panel while a bomb is still falling (#148)", async () => {
    const save = vi.fn(savedOk);
    const presentation = new AttackPresentation();
    let falling = true;
    presentation.hold(() => falling);
    mount(save, undefined, presentation);
    act();
    session.retreat();
    // The save does not wait for the screen.
    expect(save).toHaveBeenCalledTimes(1);
    expect(modal.querySelector(".attack-end")).toBeNull();
    await flush();
    vi.advanceTimersByTime(500);
    expect(modal.querySelector(".attack-end")).toBeNull();
    // The rain is down: the panel opens on the save as it stands.
    falling = false;
    vi.advanceTimersByTime(100);
    expect(modal.querySelector(".attack-end")).not.toBeNull();
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
  });

  it("leaves the battle as it stands behind a real attack's end panel (#308)", async () => {
    // Only the Baiter's report puts the battle to rest; a real attack is unchanged.
    const presentation = new AttackPresentation();
    const settle = vi.fn();
    presentation.settleWith(settle);
    mount(vi.fn(savedOk), undefined, presentation);
    act();
    session.retreat();
    await flush();
    vi.advanceTimersByTime(200);
    expect(modal.querySelector(".attack-end")).not.toBeNull();
    expect(settle).not.toHaveBeenCalled();
  });

  it("opens the panel after the longest wait even if the screen never settles (#148)", () => {
    const presentation = new AttackPresentation();
    presentation.hold(() => true);
    mount(vi.fn(savedOk), undefined, presentation);
    act();
    session.retreat();
    expect(modal.querySelector(".attack-end")).toBeNull();
    clock += END_PANEL_MAX_WAIT_MS;
    vi.advanceTimersByTime(100);
    expect(modal.querySelector(".attack-end")).not.toBeNull();
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Saving the result…");
  });

  it("never opens a held panel after the scene has gone (#148)", () => {
    const presentation = new AttackPresentation();
    presentation.hold(() => true);
    mount(vi.fn(savedOk), undefined, presentation);
    act();
    session.retreat();
    teardown?.();
    teardown = undefined;
    clock += END_PANEL_MAX_WAIT_MS;
    vi.advanceTimersByTime(END_PANEL_MAX_WAIT_MS);
    expect(modal.querySelector(".attack-end")).toBeNull();
  });

  it("names monsters in the attack report from the army panel's table", () => {
    const save = vi.fn(
      async (_payload: AttackSavePayload): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 1 }) as BaseSaveResponse,
    );
    mount(save);
    session.appendFling({ x: -100, y: -100, monsters: { C1: 2 } });
    session.retreat();
    const payload = save.mock.calls[0]![0]!;
    expect(payload.attackreport).toContain("Flung 2 Pokey at (-100, -100)");
  });

  it("shows the defender's new protection when the save's envelope carries one", async () => {
    mount(async () => ({ error: 0, basesaveid: 1, protected: clock / 1000 + 8 * 3600 }) as BaseSaveResponse);
    act();
    session.retreat();
    await flush();
    const protection = modal.querySelector<HTMLElement>(".attack-end__protection")!;
    expect(protection.hidden).toBe(false);
    expect(protection.textContent).toBe("Kozu is now under damage protection for 8 h.");
  });

  it("on a failure shows the error with Retry, retries once asked, and never sends twice in flight", async () => {
    const first = deferred<BaseSaveResponse>();
    const second = deferred<BaseSaveResponse>();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    mount(save);
    act();
    session.retreat();
    expect(save).toHaveBeenCalledTimes(1);

    first.reject(new NetworkError("offline", null));
    await flush();
    const status = modal.querySelector(".attack-end__status")!;
    expect(status.textContent).toBe("Could not reach the server to save the result.");
    const retry = modal.querySelector<HTMLButtonElement>(".attack-end__retry")!;
    expect(retry.hidden).toBe(false);

    retry.click();
    expect(save).toHaveBeenCalledTimes(2);
    expect(status.textContent).toBe("Saving the result…");
    // A second click while the retry is still in flight does not send a third.
    retry.click();
    expect(save).toHaveBeenCalledTimes(2);

    second.resolve({ error: 0, basesaveid: 1 } as BaseSaveResponse);
    await flush();
    expect(status.textContent).toBe("Result saved.");
    retry.click();
    expect(save).toHaveBeenCalledTimes(2);
  });

  describe("a lost connection (owner, 28 Dec 2026)", () => {
    const offline = () => new NetworkError("offline", null);

    it("sends the save again by itself, each wait longer, until it lands", async () => {
      const save = vi.fn().mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline()).mockImplementation(savedOk);
      mount(save);
      act();
      session.retreat();
      await flush();
      expect(save).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(RESEND_WAITS_MS[0]!);
      expect(save).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(RESEND_WAITS_MS[0]!);
      expect(save).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(RESEND_WAITS_MS[1]! - RESEND_WAITS_MS[0]!);
      expect(save).toHaveBeenCalledTimes(3);
      expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(save).toHaveBeenCalledTimes(3);
    });

    it("sends it at once as the connection comes back", async () => {
      const save = vi.fn().mockRejectedValueOnce(offline()).mockImplementation(savedOk);
      mount(save);
      act();
      session.retreat();
      await flush();
      window.dispatchEvent(new Event("online"));
      await flush();
      expect(save).toHaveBeenCalledTimes(2);
      window.dispatchEvent(new Event("online"));
      expect(save).toHaveBeenCalledTimes(2);
    });

    it("stops a few minutes past the attack's window, and on teardown", async () => {
      const save = vi.fn().mockRejectedValue(offline());
      mount(save);
      act();
      clock += (saveWindowSeconds(false) + 181) * 1_000;
      session.retreat();
      await flush();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it("a refusal is not sent again by itself", async () => {
      const save = vi.fn().mockRejectedValue(new ApiError("no", { status: 200, details: { data: { reason: "expired" } } }));
      mount(save);
      act();
      session.retreat();
      await flush();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(save).toHaveBeenCalledTimes(1);
    });
  });

  describe("a save that comes after the server landed the attack (owner, 28 Dec 2026)", () => {
    const answered = async (landedbattle: Record<string, unknown>, extra: Partial<BaseSaveResponse> = {}) => {
      mount(vi.fn(async () => ({ error: 0, basesaveid: 1, alreadysaved: 1, landedbattle, ...extra }) as unknown as BaseSaveResponse));
      act();
      session.retreat();
      await flush();
    };
    const stats = () => modal.querySelector(".attack-end__stats")!.textContent!;

    it("shows the battle that landed, not the screen's own", async () => {
      await answered(
        { damage: 100, felled: 7, sent: 41, born: 0, lost: 23, champions: [], loot: { r1: 500, r2: 0, r3: 0, r4: 0 } },
        { lootcredited: { r1: 500, r2: 0, r3: 0, r4: 0 } },
      );
      expect(modal.textContent).toContain("Victory! Kozu's camp is destroyed.");
      expect(modal.textContent).toContain(LANDED_WITHOUT_YOU);
      expect(stats()).toContain("7");
      expect(stats()).toContain("23");
      const loot = [...modal.querySelectorAll<HTMLElement>(".attack-end__loot-item")];
      expect(loot[0]!.textContent).toContain("+500");
    });

    it("does not call the page late when it was its own finished battle, only landed later", async () => {
      await answered({ damage: 100, felled: 7, sent: 41, born: 0, lost: 23, champions: [], loot: { r1: 500, r2: 0, r3: 0, r4: 0 }, saved: 1 });
      expect(modal.textContent).toContain("Victory! Kozu's camp is destroyed.");
      expect(modal.textContent).not.toContain(LANDED_WITHOUT_YOU);
    });

    it("says so when the battle was called off", async () => {
      await answered({ felled: 0, sent: 1, born: 0, lost: 1, champions: [], loot: { r1: 0, r2: 0, r3: 0, r4: 0 }, calledoff: 1 });
      expect(modal.textContent).toContain("The battle was called off.");
      expect(modal.textContent).toContain(CALLED_OFF);
      expect(modal.textContent).not.toContain("Victory");
    });
  });

  /** `attackResultPendingErr`: the server's replay ran past its deadline (#23). */
  const replayTimeout = (): ApiError =>
    new ApiError("The attack's result is still being worked out. It will be in your yard shortly.", {
      status: 200,
      serverStatus: 503,
      code: "The attack's result is still being worked out. It will be in your yard shortly.",
      details: { status: 503, data: { reason: "replayTimeout" } },
    });

  /** The same attack on a Map Room 1 tribe, which has no checkpoint. */
  const onTribe = (): void => {
    session = new AttackSession({ target: { ...targetOf(), baseid: "2", mapversion: 1 }, seed: 1 });
    session.start();
  };

  it("says a Map Room 2 result is still being worked out, lets the player go, and sends nothing more", async () => {
    const save = vi.fn(async () => {
      throw replayTimeout();
    });
    mount(save);
    act();
    session.retreat();
    await flush();

    expect(modal.querySelector(".attack-end__status")!.textContent).toBe(PENDING_MESSAGE);
    expect(modal.querySelector(".attack-end__status--pending")).not.toBeNull();
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    expect(modal.querySelector<HTMLButtonElement>(".attack-end__return")!.disabled).toBe(false);

    vi.advanceTimersByTime(REPLAY_RESEND_DELAY_MS * 3);
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("sends a Map Room 1 tribe's timed-out save once more after a few seconds", async () => {
    onTribe();
    const save = vi
      .fn()
      .mockRejectedValueOnce(replayTimeout())
      .mockResolvedValueOnce({ error: 0, basesaveid: 0 } as BaseSaveResponse);
    mount(save);
    act();
    session.retreat();
    await flush();

    const status = modal.querySelector(".attack-end__status")!;
    expect(status.textContent).toBe(PENDING_RESEND_MESSAGE);
    vi.advanceTimersByTime(REPLAY_RESEND_DELAY_MS - 1);
    expect(save).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![0]).toEqual(save.mock.calls[0]![0]);
    expect(status.textContent).toBe("Result saved.");
  });

  it("shows a late tribe save the server answers as already saved as a saved result, its banked loot on the HUD (patch 10.2)", async () => {
    onTribe();
    const banked = { r1: 900, r2: 400, r3: 0, r4: 50 };
    const save = vi.fn(
      async (): Promise<BaseSaveResponse> =>
        ({ error: 0, basesaveid: 0, alreadysaved: 1, lootcredited: banked }) as BaseSaveResponse,
    );
    mount(save);
    act();
    session.retreat();
    await flush();
    vi.advanceTimersByTime(100);

    const status = modal.querySelector(".attack-end__status")!;
    expect(status.textContent).toBe("Result saved.");
    expect(status.textContent).not.toMatch(/no longer yours/);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    expect(creditLoot).toHaveBeenCalledExactlyOnceWith(banked);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("gives a tribe save up after its one resend times out too, leaving Retry to the player", async () => {
    onTribe();
    const save = vi.fn(async () => {
      throw replayTimeout();
    });
    mount(save);
    act();
    session.retreat();
    await flush();
    vi.advanceTimersByTime(REPLAY_RESEND_DELAY_MS);
    await flush();

    expect(save).toHaveBeenCalledTimes(2);
    expect(modal.querySelector(".attack-end__status")!.textContent).toBe(PENDING_GAVE_UP.message);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(false);

    vi.advanceTimersByTime(REPLAY_RESEND_DELAY_MS * 3);
    await flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("treats an expired attack as final: the §4.7 notice, no Retry, a confirmed way out", async () => {
    const error = new ApiError("This attack is no longer yours to save. Reload your yard.", {
      status: 200,
      serverStatus: 403,
      code: "This attack is no longer yours to save. Reload your yard.",
      details: { status: 403, data: { reason: "expired" } },
    });
    mount(async () => {
      throw error;
    });
    act();
    session.retreat();
    await flush();
    expect(modal.querySelector(".attack-end__status")!.textContent).toMatch(/expired before it could be saved/);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    const leave = modal.querySelector<HTMLButtonElement>(".attack-end__leave")!;
    expect(leave.hidden).toBe(false);
    leave.click();
    expect(goToMap).not.toHaveBeenCalled();
    modal.querySelector<HTMLButtonElement>(".attack-end__leave-yes")!.click();
    expect(goToMap).toHaveBeenCalledTimes(1);
  });

  it("warns once on the wall clock a margin before the server's save window closes", () => {
    mount(async () => ({ error: 0, basesaveid: 1 }) as BaseSaveResponse);
    const shown = () => notices.element.textContent ?? "";
    clock += (saveWindowSeconds(false) - WINDOW_MARGIN_SECONDS - 1) * 1000;
    vi.advanceTimersByTime(1000);
    expect(shown()).toBe("");

    clock += 1000;
    vi.advanceTimersByTime(1000);
    expect(shown()).toContain("stops accepting this attack's result in about 30 s");

    // Said once; and it goes away when the attack ends.
    notices.clear("attack-window");
    clock += 5000;
    vi.advanceTimersByTime(1000);
    expect(shown()).toBe("");
  });

  it("warns a Declare War attack on the wall clock, a margin before its own longer window closes (#61)", () => {
    // Declare War's window is its 420 s countdown, the 120 s grace and a spare minute.
    session = new AttackSession({ target: targetOf(), seed: 1, declareWar: true });
    session.start();
    expect(session.state().countdownSeconds).toBe(DECLARE_WAR_COUNTDOWN_SECONDS);
    mount(async () => ({ error: 0, basesaveid: 1 }) as BaseSaveResponse);
    expect(saveWindowSeconds(true)).toBe(600);
    // Not at the ordinary window's margin…
    clock += (saveWindowSeconds(false) - WINDOW_MARGIN_SECONDS) * 1000;
    vi.advanceTimersByTime(1000);
    expect(notices.element.textContent).not.toContain("stops accepting");
    // …but at its own.
    clock += (saveWindowSeconds(true) - saveWindowSeconds(false)) * 1000;
    vi.advanceTimersByTime(1000);
    expect(session.state().phase).toBe("running");
    expect(notices.element.textContent).toContain("stops accepting this attack's result in about 30 s");
  });

  it("does not warn after the attack is over, and clears the warning on the end", () => {
    mount(async () => ({ error: 0, basesaveid: 1 }) as BaseSaveResponse);
    clock += saveWindowSeconds(false) * 1000;
    vi.advanceTimersByTime(1000);
    expect(notices.element.textContent).toContain("stops accepting");
    session.retreat();
    expect(notices.element.textContent).toBe("");
  });

  describe("leaving the attack screen (#138)", () => {
    const hide = (): void => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };

    afterEach(() => {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      setAuthToken(null);
    });

    it("a reload or closed tab ends the battle there and sends its save once, as a keepalive", () => {
      const save = vi.fn(savedOk);
      const onLeave = vi.fn(savedOk);
      mount(save, onLeave);
      act();
      window.dispatchEvent(new Event("pagehide"));

      expect(session.state()).toMatchObject({ phase: "ended", endReason: "left" });
      expect(save).not.toHaveBeenCalled();
      expect(onLeave).toHaveBeenCalledTimes(1);
      const payload = onLeave.mock.calls[0]![0]!;
      expect(payload).toMatchObject({ basesaveid: 1, attackid: 77, over: true });
      expect(payload.flinglog).toEqual(session.flingLog());
      expect(payload.attackreport).toContain("Left the attack");
      expect(modal.textContent).toContain("You left the attack");

      // A second pagehide, the hidden state and the teardown that follow: still once.
      window.dispatchEvent(new Event("pagehide"));
      hide();
      teardown?.();
      teardown = undefined;
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(save).not.toHaveBeenCalled();
    });

    it("a hidden tab does not end the attack; pagehide still does", async () => {
      const save = vi.fn(savedOk);
      const onLeave = vi.fn(savedOk);
      mount(save, onLeave);
      act();
      hide();
      expect(session.state().phase).toBe("running");
      expect(onLeave).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(modal.children).toHaveLength(0);

      // Back to the tab, the battle carries on; then the tab is closed.
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      session.advance(1);
      expect(session.state().phase).toBe("running");
      hide();
      window.dispatchEvent(new Event("pagehide"));
      expect(session.state().endReason).toBe("left");
      expect(onLeave).toHaveBeenCalledTimes(1);
      await flush();
      expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
    });

    it("an attack with nothing dropped saves nothing, and tells the server once that it is over (owner, 28 Dec 2026)", () => {
      setAuthToken("before-sign-out");
      const save = vi.fn(savedOk);
      const onLeave = vi.fn(savedOk);
      mount(save, onLeave);
      hide();
      expect(tellLeft).not.toHaveBeenCalled();
      expect(session.state().phase).toBe("running");
      window.dispatchEvent(new Event("pagehide"));
      teardown?.();
      teardown = undefined;
      expect(onLeave).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(tellLeft).toHaveBeenCalledTimes(1);
      expect(tellLeft.mock.calls[0]![1]).toBe("before-sign-out");
      // A page the browser kept and shows again finds its attack over.
      expect(session.state().phase).toBe("ended");
    });

    it("in-app navigation away with nothing dropped tells it too", () => {
      mount(vi.fn(savedOk));
      teardown?.();
      teardown = undefined;
      expect(tellLeft).toHaveBeenCalledTimes(1);
    });

    it("in-app navigation away ends it too, with the token from before a sign-out", () => {
      setAuthToken("before-sign-out");
      const onLeave = vi.fn(savedOk);
      mount(vi.fn(savedOk), onLeave);
      act();
      setAuthToken(null);
      teardown?.();
      teardown = undefined;
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(onLeave.mock.calls[0]![1]).toBe("before-sign-out");
    });

    it("a save still on its way as the page goes is sent again as a keepalive, once", async () => {
      const pending = deferred<BaseSaveResponse>();
      const save = vi.fn((_payload: AttackSavePayload) => pending.promise);
      const onLeave = vi.fn(savedOk);
      mount(save, onLeave);
      act();
      session.retreat();
      expect(save).toHaveBeenCalledTimes(1);

      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("pagehide"));
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(onLeave.mock.calls[0]![0]).toEqual(save.mock.calls[0]![0]);

      // The keepalive copy landed; the ordinary one is then refused as a duplicate.
      await flush();
      pending.reject(new ApiError("no", { status: 200, details: { data: { reason: "finalising" } } }));
      await flush();
      expect(modal.querySelector(".attack-end__status")!.textContent).toBe("Result saved.");
    });

    it("an in-app exit leaves a save already on its way to finish on its own", () => {
      const onLeave = vi.fn(savedOk);
      mount(() => deferred<BaseSaveResponse>().promise, onLeave);
      act();
      session.retreat();
      teardown?.();
      teardown = undefined;
      expect(onLeave).not.toHaveBeenCalled();
    });

    it("stops listening once torn down", () => {
      const onLeave = vi.fn(savedOk);
      mount(vi.fn(savedOk), onLeave);
      teardown?.();
      teardown = undefined;
      act();
      window.dispatchEvent(new Event("pagehide"));
      expect(onLeave).not.toHaveBeenCalled();
    });
  });

  it("tears down the panel and the timer", () => {
    mount(async () => ({ error: 0, basesaveid: 1 }) as BaseSaveResponse);
    act();
    session.retreat();
    expect(modal.children).toHaveLength(1);
    teardown?.();
    teardown = undefined;
    expect(modal.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("describeSaveFailure", () => {
  it("names the reason and says whether a retry could help", () => {
    expect(describeSaveFailure(new NetworkError("x", null))).toEqual({
      message: "Could not reach the server to save the result.",
      canRetry: true,
    });
    const refused = (reason: string) =>
      new ApiError("no", { status: 200, details: { data: { reason } } });
    expect(describeSaveFailure(refused("expired")).canRetry).toBe(false);
    expect(describeSaveFailure(refused("bombSpend")).canRetry).toBe(false);
    expect(describeSaveFailure(refused("replayMismatch")).canRetry).toBe(false);
    expect(describeSaveFailure(refused("finalising")).canRetry).toBe(false);
    // A replay that did not bear the save out says what happens to the attack (#201).
    expect(describeSaveFailure(refused("replayMismatch"))).toEqual({
      message: `${REPLAY_MISMATCH_MESSAGE} ${REPLAY_MISMATCH_SETTLES}`,
      canRetry: false,
    });
    // Never "Nothing from this attack was saved": every attack, a yard with no
    // row's included, lands from its checkpoint (Max's Descent, 12 Nov 2026).
    expect(describeSaveFailure(refused("replayMismatch")).message).not.toContain("Nothing");
    expect(describeSaveFailure(refused("wrong-attacker"))).toEqual({
      message: "The server refused the result: no",
      canRetry: false,
    });
    // A yard gone since the attack began (410 `baseGone`): the server's own words, no retry.
    expect(
      describeSaveFailure(new ApiError("Yard changed.", { status: 410, details: { data: { reason: "baseGone" } } })),
    ).toEqual({ message: "Yard changed.", canRetry: false });
    expect(describeSaveFailure(new ApiError("boom", { status: 500 }))).toEqual({
      message: "The result was not saved: boom",
      canRetry: true,
    });
    expect(describeSaveFailure("?")).toEqual({ message: "The result was not saved.", canRetry: true });
  });
});

describe("creditedOf", () => {
  it("reads the banked loot off the save response, or null when it is not there", () => {
    const response = (extra: object) => ({ error: 0, basesaveid: 1, ...extra }) as BaseSaveResponse;
    expect(creditedOf(response({ lootcredited: { r1: 5, r2: "3", r3: -1 } }))).toEqual({
      r1: 5,
      r2: 3,
      r3: 0,
      r4: 0,
    });
    expect(creditedOf(response({}))).toBeNull();
  });
});
