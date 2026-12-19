import { describe, expect, it, vi } from "vitest";
import { attackWithFriendWarning } from "./attackWarning";

const container = {} as HTMLElement;
const deps = (friend: boolean, answer: boolean) => ({
  isFriend: vi.fn(() => friend),
  confirm: vi.fn(async () => answer),
});

describe("attackWithFriendWarning", () => {
  it("asks first when the target is a friend, and attacks on Attack anyway", async () => {
    const d = deps(true, true);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ann" }, container, go, d);
    expect(d.isFriend).toHaveBeenCalledWith(7);
    expect(d.confirm).toHaveBeenCalledWith(container, "Ann");
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not attack when the player cancels", async () => {
    const d = deps(true, false);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ann" }, container, go, d);
    expect(d.confirm).toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("attacks a non-friend straight away with no warning", async () => {
    const d = deps(false, false);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob" }, container, go, d);
    expect(d.confirm).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("attacks a wild camp (no owner) with no warning", async () => {
    const d = deps(true, false);
    const go = vi.fn();
    await attackWithFriendWarning({ name: "Camp" }, container, go, d);
    expect(d.confirm).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });
});

describe("attackWithFriendWarning: an alliance mate (beta 7)", () => {
  const GANG = { name: "Goo Gang", image: 12 };
  const mateDeps = (friend: boolean, answer: boolean) => ({
    ...deps(friend, true),
    confirmMate: vi.fn(async () => answer),
  });

  it("asks 'in your alliance, attack anyway?' and attacks on yes", async () => {
    const d = mateDeps(false, true);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ana", ally: GANG }, container, go, d);
    expect(d.confirmMate).toHaveBeenCalledWith(container, "Ana", GANG);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not attack when the player cancels", async () => {
    const d = mateDeps(false, false);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ana", ally: GANG }, container, go, d);
    expect(go).not.toHaveBeenCalled();
  });

  it("asks a mate who is also a friend once, as a mate", async () => {
    const d = mateDeps(true, true);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ana", ally: GANG }, container, go, d);
    expect(d.confirmMate).toHaveBeenCalledTimes(1);
    expect(d.confirm).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("leaves a non-mate to the friend warning", async () => {
    const d = mateDeps(true, true);
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ann" }, container, go, d);
    expect(d.confirmMate).not.toHaveBeenCalled();
    expect(d.confirm).toHaveBeenCalledWith(container, "Ann");
  });
});

describe("attackWithFriendWarning: the player's own shield (owner, 14 Dec 2026)", () => {
  const shieldDeps = (opts: { friend?: boolean; shieldLeft: number; answer: boolean; mate?: boolean }) => ({
    isFriend: vi.fn(() => opts.friend ?? false),
    confirm: vi.fn(async () => true),
    confirmMate: vi.fn(async () => opts.mate ?? true),
    shieldLeft: vi.fn(() => opts.shieldLeft),
    confirmShield: vi.fn(async () => opts.answer),
  });

  it("asks 'Attacking will end your shield' before attacking a player while shielded, and attacks on Attack", async () => {
    const d = shieldDeps({ shieldLeft: 6 * 86_400, answer: true });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob" }, container, go, d);
    expect(d.confirmShield).toHaveBeenCalledWith(container, 6 * 86_400);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not attack when the player cancels: the shield stays", async () => {
    const d = shieldDeps({ shieldLeft: 3_600, answer: false });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob" }, container, go, d);
    expect(go).not.toHaveBeenCalled();
  });

  it("asks nothing without a shield", async () => {
    const d = shieldDeps({ shieldLeft: 0, answer: false });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob" }, container, go, d);
    expect(d.confirmShield).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("asks before a Map Room 2 wild camp too (owner, 15 Dec 2026), and attacks on Attack", async () => {
    const d = shieldDeps({ shieldLeft: 6 * 86_400, answer: true });
    const go = vi.fn();
    await attackWithFriendWarning({ name: "Legionnaire camp", kind: "wild" }, container, go, d);
    expect(d.isFriend).not.toHaveBeenCalled();
    expect(d.confirmShield).toHaveBeenCalledWith(container, 6 * 86_400);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not attack a Map Room 2 camp when the shield question is cancelled", async () => {
    const d = shieldDeps({ shieldLeft: 3_600, answer: false });
    const go = vi.fn();
    await attackWithFriendWarning({ name: "Legionnaire camp", kind: "wild" }, container, go, d);
    expect(go).not.toHaveBeenCalled();
  });

  it("asks before a Map Room 2 outpost", async () => {
    const d = shieldDeps({ shieldLeft: 3_600, answer: true });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob", kind: "outpost" }, container, go, d);
    expect(d.confirmShield).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("asks nothing before a Map Room 1 tribe or a Brukkarg event yard, which keep the shield", async () => {
    const d = shieldDeps({ shieldLeft: 6 * 86_400, answer: false });
    const go = vi.fn();
    await attackWithFriendWarning({ name: "Kozu", kind: "wild", mapversion: 1 }, container, go, d);
    await attackWithFriendWarning(
      { name: "Brukkarg", kind: "wild", mapversion: 1, eventYard: {} as never },
      container,
      go,
      d,
    );
    expect(d.confirmShield).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(2);
  });

  it("asks before a Map Room 1 player's yard", async () => {
    const d = shieldDeps({ shieldLeft: 3_600, answer: true });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 8, name: "Bob", kind: "main", mapversion: 1 }, container, go, d);
    expect(d.confirmShield).toHaveBeenCalledTimes(1);
  });

  it("asks after the friend question, and not at all when that one is cancelled", async () => {
    const d = { ...shieldDeps({ friend: true, shieldLeft: 3_600, answer: true }), confirm: vi.fn(async () => false) };
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ann" }, container, go, d);
    expect(d.confirm).toHaveBeenCalled();
    expect(d.confirmShield).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("asks after the alliance mate question too", async () => {
    const d = shieldDeps({ shieldLeft: 3_600, answer: true });
    const go = vi.fn();
    await attackWithFriendWarning({ owner: 7, name: "Ana", ally: { name: "Goo Gang", image: 12 } }, container, go, d);
    expect(d.confirmMate).toHaveBeenCalled();
    expect(d.confirmShield).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
