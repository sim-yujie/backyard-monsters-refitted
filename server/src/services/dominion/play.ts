import { BaseType } from "../../enums/Base.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { cullHousing } from "../yard/housing.js";
import { armyView, clearHatching, hatch, removeHatching, saveHatchPreset, sendHatchPreset, switchChampion } from "./economy.js";
import { fight } from "./fight.js";
import { construct, rebuildTraps } from "./construction.js";
import { setGarrison } from "./bunker.js";
import { startBotHours, takeBotVisit } from "./botHours.js";
import { botTurn, loadBunkers } from "./bots.js";
import { moveBuilding } from "./layout.js";
import { applyLayout } from "./blueprint.js";
import { advanceLiveAttack, beginLiveAttack, closeExpiredAttacks, nextAttackExpiry, repeatLiveAttack } from "./liveAttack.js";
import type { PracticeAction, PracticeView } from "./practiceTypes.js";
import { DAY, dominionEndsAt, HOUR, spendDominionAction } from "./rules.js";
import { dominionSampleTimes } from "./scoring.js";
import {
  adoptTerrain, advanceEconomy, alertPlayer, coord, buildings, canClaim, combatantBusy, economySources, isHuman, kitsOf, price, PracticeRefusal,
  reachOf, refuse, scores, siteAt, startRepairs, tell, viewWorld, yardUnderAttack, type Site, type World,
} from "./world.js";
import { planDominionStarterKit } from "./yard.js";

function trimHousing(w: World, slot: number) {
  const e = w.seats[slot]!.economy;
  const kits = kitsOf(w, slot);
  const { capacity, used } = armyView(e, kits.length, kits, economySources(w, slot));
  if (used > capacity) {
    const levels = Object.fromEntries(Object.keys(e.housed).map(id => [id, maxTrainingLevel(id)]));
    e.housed = cullHousing(e.housed, capacity, levels).housed;
  }
}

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
  site.owner = slot;
  site.kind = "outpost";
  delete site.generated;
  delete site.level;
  site.shield = w.now + 12 * HOUR;
  site.grant = undefined;
  site.hits = [];
  if (previous !== null) {
    const loser = w.seats[previous]!;
    if (loser.defence?.cell === site.id) delete loser.defence;
    trimHousing(w, previous);
    const lost = { by: player.alias, yard: { kind: "outpost", cell: site.id, ...coord(site.id) } } as const;
    tell(w, player.alias + " captured your outpost.", previous, { kind: "lost", ...lost });
    alertPlayer(w, { slot: previous, kind: "lost", ...lost });
  }
  for (const seat of w.seats) if (seat.repeat?.cell === site.id) delete seat.repeat;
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
    type: BaseType.OUTPOST, buildingdata: site.buildings, buildinghealthdata: site.health,
  }, e.resources, kit, w.now);
  e.resources = plan.resources;
  site.kit = kit;
  site.buildings = plan.slices.buildingdata;
  site.health = {};
  site.damage = 0;
  site.repairs = 0;
  delete site.firedTraps;
  trimHousing(w, slot);
}

const overloaded = (err: unknown): boolean =>
  err instanceof PracticeRefusal || err instanceof ClientSafeError || err instanceof RangeError;

async function advance(w: World, until: number) {
  adoptTerrain(w);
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
      const visit = raid
        ? { slot: [1, 4, 3, 12][Math.floor((next - w.startsAt) / DAY) % 4]!, kind: "turn" }
        : takeBotVisit(w);
      if (raid) w.raidAt += 12 * HOUR;
      else w.turn++;
      if (!visit) continue;
      try {
        if (visit.kind === "load") loadBunkers(w, visit.slot);
        else await botTurn(w, visit.slot, raid);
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
  const site = "cell" in action ? siteAt(w, action.cell) : undefined;
  if ("cell" in action && action.kind !== "attack-progress" && (!site || !reachOf(w, slot)(site.id, 2))) {
    refuse("This yard is beyond your sight.");
  }
  if ((player.combat || combatantBusy(w, slot)) && !["open", "setup", "refresh", "scout", "begin-attack", "attack-progress", "advance"].includes(action.kind)) {
    refuse("Finish the battle before issuing new yard orders.");
  }
  // Preserve the attacker's exclusive claim even if the defender is online.
  if (site?.kind === "outpost" && site.owner === slot && site.grant !== undefined && w.now < site.lastHit + 600 &&
      action.kind !== "scout") refuse("An attacker still has a takeover claim on this outpost.");
  let message = "";
  let lastBattle: PracticeView["lastBattle"];
  const hatching: Pick<PracticeView, "hatchResult" | "hatchRemoveResult" | "hatchClearResult" | "hatchPresetResult"> = {};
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
      const kits = kitsOf(w, slot);
      const sources = economySources(w, slot);
      try {
        switch (action.kind) {
          case "hatch":
            hatching.hatchResult = hatch(e, action.id, action.count, w.now, kits.length, kits, sources, true);
            if (hatching.hatchResult.added) message = "Hatchery queue updated.";
            break;
          case "hatch-remove":
            hatching.hatchRemoveResult = removeHatching(e, action, kits, sources);
            break;
          case "hatch-clear":
            hatching.hatchClearResult = clearHatching(e, kits.length, sources);
            break;
          case "hatch-preset-save":
            saveHatchPreset(e, action.slot, action.stacks);
            break;
          case "hatch-preset-send":
            hatching.hatchPresetResult = sendHatchPreset(e, action.slot, sources);
            break;
        }
      } catch (err) {
        refuse(err instanceof Error ? err.message : "Unable to update the hatchery.");
      }
      break;
    }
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
    case "repeat":
    case "attack": {
      const plan = action.kind === "attack" ? action : player.repeat;
      if (!plan || plan.cell !== action.cell) return refuse("There is no previous attack on this yard.");
      if ("events" in plan && plan.events && plan.tick !== undefined) {
        ({ message, lastBattle } = await repeatLiveAttack(w, slot, site!, plan.events, plan.tick));
      } else {
        ({ message, lastBattle } = await fight(w, slot, site!, plan.drops, plan.bombs, action.kind === "repeat"));
      }
      break;
    }
    case "begin-attack":
      beginLiveAttack(w, slot, site!);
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
  const view = { ...viewWorld(w, shown, message, slot), ...hatching };
  if (lastBattle) view.lastBattle = lastBattle;
  return view;
}
