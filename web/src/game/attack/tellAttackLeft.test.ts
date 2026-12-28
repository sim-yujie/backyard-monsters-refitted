import { describe, expect, it, vi } from "vitest";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { tellAttackLeft } from "@/game/attack/tellAttackLeft";

const target = (load: Record<string, unknown>, extra: Partial<AttackTarget> = {}): AttackTarget =>
  ({ baseid: "3502", kind: "wild", mapversion: 2, load, ...extra }) as unknown as AttackTarget;

describe("telling the server an attack was left (owner, 28 Dec 2026)", () => {
  const told = async (left: AttackTarget): Promise<unknown[]> => {
    const send = vi.fn(async () => ({ error: 0 }));
    await tellAttackLeft(left, "token", send as never);
    return send.mock.calls;
  };

  it("names a yard with a row by its row, and one without by its base id", async () => {
    expect(await told(target({ basesaveid: 11, attackid: 77 }))).toEqual([[{ basesaveid: 11, baseid: "3502", attackid: 77 }, "token"]]);
    for (const extra of [{ mapversion: 1 }, { descentYard: 3 }, { infernoTribe: true }] as const) {
      expect(await told(target({ attackid: 77 }, extra))).toEqual([[{ basesaveid: 0, baseid: "3502", attackid: 77 }, "token"]]);
    }
  });

  it("says nothing of a fight the server keeps no attack for", async () => {
    expect(await told(target({ basesaveid: 11, attackid: 0 }))).toEqual([]);
    expect(await told(target({ attackid: 77 }))).toEqual([]);
    expect(await told(target({}))).toEqual([]);
  });

  it("never rejects: a call that is lost is made good by the next load", async () => {
    const send = vi.fn(async () => Promise.reject(new Error("offline")));
    await expect(tellAttackLeft(target({ basesaveid: 11, attackid: 77 }), null, send as never)).resolves.toBeUndefined();
  });
});
