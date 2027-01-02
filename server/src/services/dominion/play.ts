import { BaseType } from "../../enums/Base.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { adoptArmies, homeOf, juice, moveBatch, orderAt } from "./armies.js";
import { switchChampion } from "./economy.js";
import { fight } from "./fight.js";
import { construct, drawWalls, rebuildTraps } from "./construction.js";
import { setGarrison } from "./bunker.js";
import { startBotHours, takeBotVisit } from "./botHours.js";
import { botTurn } from "./bots.js";
import { moveBuilding } from "./layout.js";
import { applyLayout } from "./blueprint.js";
import { advanceLiveAttack, beginLiveAttack, beginWithMoves, closeExpiredAttacks, nextAttackExpiry, repeatAttack } from "./liveAttack.js";
import type { PracticeAction, PracticeView } from "./practiceTypes.js";
import { adoptPlans, planFor, smartMoveFor } from "./repeatPlans.js";
import { DAY, dominionEndsAt, HOUR, spendDominionAction } from "./rules.js";
import { dominionSampleTimes } from "./scoring.js";
import {
  adoptTerrain, advanceEconomy, alertPlayer, coord, buildings, canClaim, combatantBusy, isHuman, price, PracticeRefusal,
  reachOf, refuse, scores, siteAt, startRepairs, tell, viewWorld, yardUnderAttack, type Site, type World,
} from "./world.js";
import { planDominionStarterKit } from "./yard.js";
import { ACADEMY } from "./yardArmy.js";

export function capture(w: World, slot: number, site: Site) {
  if (yardUnderAttack(w, site.id) || (site.owner !== null && combatantBusy(w, site.owner))) {
    refuse("This outpost is involved in a battle.");
  }
  if (!reachOf(w, slot)(site.id) || !canClaim(w, slot, site)) refuse("This yard can’t be captured now.");
  const cost = price(w, slot, site);
  const player = w.seats[slot]!;
  const pool = player.economy.resources;
  if (RESOURCE_KEYS.some(k => pool[k] < cost)) refuse("You need more resources to take this outpost.");
  for (const key of RESOURCE_KEYS) pool[key] -= cost;
  const previous = site.owner;
  if (previous === null) {
    site.buildings = { "1": { t: 112, id: 1, X: -65, Y: -65, x: -65, y: -65, l: 1 } };
    site.health = {};
    site.damage = 0;
    site.stock = undefined;
  }
  // Housed and hatching monsters are lost with the yard. Bunker garrisons stand in its buildings, and stay.
  delete site.monsters;
  site.owner = slot;
  site.kind = "outpost";
  delete site.generated;
  delete site.level;
  site.shield = w.now + 12 * HOUR;
  site.grant = undefined;
  site.hits = [];
  if (previous !== null) {
    const lost = { by: player.alias, yard: { kind: "outpost", cell: site.id, ...coord(site.id) } } as const;
    tell(w, player.alias + " captured your outpost.", previous, { kind: "lost", ...lost });
    alertPlayer(w, { slot: previous, kind: "lost", ...lost });
  }
  // Everyone else who can see the tile hears of it, whoever took it. The loser has their own line.
  w.seats.forEach((_, recipient) => {
    if (recipient !== slot && recipient !== previous && reachOf(w, recipient)(site.id, 2)) {
      tell(w, player.alias + " claimed an outpost nearby.", recipient);
    }
  });
  tell(w, "Outpost captured. Your storage grew by 10M per resource.", slot);
}

export function buildKit(w: World, slot: number, site: Site, kit: number) {
  if (site.kind !== "outpost" || site.owner !== slot) refuse("Choose your own outpost.");
  const e = w.seats[slot]!.economy;
  const plan = planDominionStarterKit({
    type: BaseType.OUTPOST, buildingdata: site.buildings, buildinghealthdata: site.health, monsters: site.monsters, academy: ACADEMY,
  }, e.resources, kit, w.now);
  e.resources = plan.resources;
  site.kit = kit;
  site.buildings = plan.slices.buildingdata;
  site.monsters = plan.slices.monsters;
  site.health = {};
  site.damage = 0;
  site.repairs = 0;
  delete site.firedTraps;
}

const overloaded = (err: unknown): boolean =>
  err instanceof PracticeRefusal || err instanceof ClientSafeError || err instanceof RangeError;

/** The bots of the private practice that raid the player's home. */
const RAIDERS = [1, 4, 3, 12, 2, 5, 6, 7, 8, 9, 10, 11];

async function advance(w: World, until: number) {
  adoptTerrain(w);
  adoptArmies(w);
  adoptPlans(w);
  startBotHours(w);
  const end = dominionEndsAt(w.startsAt);
  const to = Math.min(until, end);
  const samples = dominionSampleTimes(w.startsAt);
  // Simulate at the time of each event, regardless of how often the browser refreshes.
  while (w.now < to) {
    const sample = samples[w.seats[0]!.samples.length] ?? Infinity;
    const next = Math.min(w.nextBotAt, w.raidAt, sample, to, nextAttackExpiry(w));
    advanceEconomy(w, next);
    await closeExpiredAttacks(w);
    if (next === sample) {
      scores(w).forEach((r, i) => w.seats[i]!.samples.push({ at: next, empirePoints: r.points }));
    }
    if (next === end) break;
    const raid = next === w.raidAt;
    if (raid || next === w.nextBotAt) {
      // One visit at a time, so time jumps never launch simultaneous attacks.
      const visit = raid ? undefined : takeBotVisit(w);
      // Until one of them has an army, the raid is only put off.
      if (raid) w.raidAt += HOUR / 6;
      else w.turn++;
      // The practice raid comes from the first of its bots that has an army ready.
      const first = Math.floor((next - w.startsAt) / DAY);
      const slots = raid ? RAIDERS.map((_, index) => RAIDERS[(first + index) % RAIDERS.length]!) : visit ? [visit.slot] : [];
      try {
        for (const slot of slots) {
          if (!await botTurn(w, slot, raid) || !raid) continue;
          w.raidAt = next + 12 * HOUR;
          break;
        }
      } catch (err) {
        if (!overloaded(err)) throw err;
        // A position can become blocked or a rival can lose its army. No free troops or wins.
      }
    }
  }
}

export async function settleSharedWorld(w: World, now: number) {
  if (!w.shared) refuse("Expected a shared event world.");
  await advance(w, now);
  w.elapsedAt = Math.max(w.elapsedAt, now);
}

/** The store owns the transaction. An invalid action rolls back its entire simulated interval. */
export async function play(w: World, action: PracticeAction, now: number, slot = 0): Promise<PracticeView> {
  if (!isHuman(w, slot)) refuse("This seat is unavailable.");
  if (w.shared && ["reset", "advance", "setup", "start"].includes(action.kind)) refuse("The server controls event time.");
  const player = w.seats[slot]!;
  if (!w.shared) {
    // Migrate private saves written before multiplayer.
    if (w.repeat) { player.repeat = w.repeat; delete w.repeat; }
    if (w.defence) { player.defence = w.defence; delete w.defence; }
  }
  if (action.kind === "start" && !w.preparing) refuse("Practice has already begun.");
  if (w.preparing && (!["open", "setup", "start", "reset", "refresh", "champion", "layout", "move"].includes(action.kind)
      || ("cell" in action && action.cell !== player.home))) refuse("Start practice before using this command.");
  // Time spent arranging the yard never advances hatching, income or bot turns.
  const elapsed = w.preparing ? 0 : Math.max(0, now - w.elapsedAt);
  if (action.kind === "start") delete w.preparing;
  w.elapsedAt = Math.max(w.elapsedAt, now);
  await advance(w, w.now + elapsed + (action.kind === "advance" ? action.seconds : 0));
  if (w.now >= dominionEndsAt(w.startsAt) && !["open", "setup", "refresh", "scout", "advance", "attack-progress"].includes(action.kind)) {
    refuse(w.shared ? "This event has ended." : "This practice season is over. Reset to start a new one.");
  }
  const e = player.economy;
  // A hatching order without a cell is for the home yard.
  const site = "cell" in action && action.cell !== undefined ? siteAt(w, action.cell) : undefined;
  if ("cell" in action && action.cell !== undefined && action.kind !== "attack-progress" && (!site || !reachOf(w, slot)(site.id, 2))) {
    refuse("This yard is beyond your sight.");
  }
  // Monsters still move between yards that are not in the battle.
  const busy = player.combat || (action.kind !== "move-monsters" && combatantBusy(w, slot));
  if (busy && !["open", "setup", "refresh", "scout", "repeat-plan", "smart-move", "begin-attack", "attack-progress", "advance"].includes(action.kind)) {
    refuse("Finish the battle before issuing new yard orders.");
  }
  // Preserve the attacker's exclusive claim even if the defender is online.
  if (site?.kind === "outpost" && site.owner === slot && site.grant !== undefined && w.now < site.lastHit + 600 &&
      action.kind !== "scout") refuse("An attacker still has a takeover claim on this outpost.");
  let message = "";
  let lastBattle: PracticeView["lastBattle"];
  const results: Pick<PracticeView, "hatchResult" | "hatchRemoveResult" | "hatchClearResult" | "hatchPresetResult" | "juiceResult" | "repeatPlan" | "smartMove" | "repeatResult"> = {};
  let shown = site;
  switch (action.kind) {
    case "setup":
    case "start":
    case "open":
    case "reset":
      shown = w.sites[player.home];
      break;
    case "hatch":
    case "hatch-remove":
    case "hatch-clear":
    case "hatch-preset-save":
    case "hatch-preset-send": {
      try {
        Object.assign(results, orderAt(w, slot, site ?? homeOf(w, slot), action));
        if (results.hatchResult?.added) message = "Hatchery queue updated.";
      } catch (err) {
        refuse(err instanceof Error ? err.message : "Unable to update the hatchery.");
      }
      break;
    }
    case "juice":
      results.juiceResult = juice(w, slot, site!, action.monsters);
      message = "Monsters juiced.";
      break;
    case "champion": {
      const change = spendDominionAction(w.startsAt, w.now, "switch-champion", player.usage);
      if (!change.ok) return refuse("You can switch champions once per day.");
      try { switchChampion(e, action.type); } catch { return refuse("Choose a different champion."); }
      if (!w.preparing) player.usage = change.usage;
      message = "Champion switched. Krallen stays with you.";
      break;
    }
    case "capture":
      capture(w, slot, site!);
      message = site!.kit ? "Captured the outpost with its layout." : "Outpost captured. Choose a Starter Kit.";
      break;
    case "kit":
      buildKit(w, slot, site!, action.kit);
      message = "Your Starter Kit is built.";
      break;
    case "build":
    case "upgrade":
    case "fortify":
      message = construct(w, slot, site!, action);
      break;
    case "walls":
      message = drawWalls(w, slot, site!, action);
      break;
    case "garrison":
      setGarrison(w, slot, site!, action.id, action.monster, action.count);
      message = "Bunker updated.";
      break;
    case "move": {
      if (site!.owner !== slot || site!.kind === "wild") return refuse("Choose your own yard.");
      site!.buildings = moveBuilding(buildings(site!), action.id, action.x, action.y, site!.kind);
      message = "Layout saved.";
      break;
    }
    case "layout":
      if (site!.owner !== slot || site!.kind === "wild") return refuse("Choose your own yard.");
      applyLayout(site!, action.positions);
      message = "Layout saved.";
      break;
    case "repair":
      if (site!.owner !== slot) return refuse("Choose your own yard.");
      startRepairs(w, site!);
      message = "Repairs started.";
      break;
    case "rebuild-traps":
      message = rebuildTraps(w, slot, site!);
      break;
    case "move-monsters":
      // Move mode says what moved.
      moveBatch(w, slot, action.pairs);
      break;
    case "repeat-plan":
      results.repeatPlan = planFor(w, slot, site!).view;
      shown = undefined;
      break;
    case "smart-move":
      results.smartMove = smartMoveFor(w, slot, site!);
      shown = undefined;
      break;
    case "repeat":
      ({ message, lastBattle, repeatResult: results.repeatResult } = await repeatAttack(w, slot, site!, action));
      break;
    case "attack":
      ({ message, lastBattle } = await fight(w, slot, site!, action.drops, action.bombs, action.shields));
      break;
    case "begin-attack":
      if (action.moves !== undefined) await beginWithMoves(w, slot, site!, action.moves, action.shields === "use");
      else beginLiveAttack(w, slot, site!, action.shields === "keep" ? "keep" : undefined);
      break;
    case "attack-progress":
      ({ message, lastBattle } = await advanceLiveAttack(w, slot, action));
      // An empty reservation may discard a generated camp's stored copy.
      if (reachOf(w, slot)(action.cell, 2)) shown = siteAt(w, action.cell);
      else shown = undefined;
      break;
    case "refresh":
    case "advance":
      // A bot can take an outpost and change visibility during the time jump.
      if (action.inspect !== undefined && reachOf(w, slot)(action.inspect, 2)) shown = siteAt(w, action.inspect);
      if (action.kind === "advance") {
        message = w.now >= dominionEndsAt(w.startsAt) ? "Final standings are ready." : "Practice time advanced.";
      }
      break;
  }
  if (w.preparing) {
    const preview = viewWorld(w, w.sites[player.home], message, slot);
    return { ...preview, preparing: true, standings: [], cells: [], ground: [] };
  }
  const view = { ...viewWorld(w, shown, message, slot), ...results };
  if (lastBattle) view.lastBattle = lastBattle;
  return view;
}
