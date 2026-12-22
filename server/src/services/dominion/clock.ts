import type { EntityManager } from "@mikro-orm/postgresql";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { dominionStart, ensureDraw } from "./roster.js";
import { dominionEndsAt } from "./rules.js";

export function startDominionClock(em: () => EntityManager, report: (error: unknown) => void): () => void {
  const startsAt = dominionStart();
  if (startsAt === null) return () => {};
  let busy = false;
  const tick = async () => {
    const now = getCurrentDateTime();
    if (busy || now < startsAt) return;
    busy = true;
    try {
      const manager = em();
      if (now < dominionEndsAt(startsAt)) await ensureDraw(manager, startsAt);
      const { tickWorlds } = await import("./shared.js");
      await tickWorlds(manager, startsAt, now);
    } catch (err) {
      report(err);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
