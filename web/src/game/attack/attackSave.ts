import type { YardEventKey } from "@/api/eventYards";
import { withLootExtras } from "./lootExtras";
import { isPracticeCamp } from "@/game/guide/practiceBox";
import { tribeOutcome, underHallFallen } from "@/game/inferno/tribeMap";
import { pitOutcome } from "@/game/inferno/pitText";
import type {
  AttackSavePayload,
  BuildingDataMap,
  ChampionSaveEntry,
  MonstersSave,
  Resources,
} from "@/api/types";
import {
  RESOURCE_KEYS,
  VICTORY_THRESHOLD,
  attackReport,
  derivedDestroyed,
  type BattleState,
  type FlingEvent,
  type FlingLog,
  type ResourceAmounts,
  type Roster,
} from "@/game/combat/rules";
import { TRAP_TYPES as RULES_TRAP_TYPES } from "@/game/combat/rules/damagePercent";
import { combatKind, type AttackEndReason, type AttackSession, type AttackSessionState } from "./AttackSession";
import type { AttackTargetKind, RosterSource, SiegeInventory } from "./attackTarget";
import { keptLoot } from "./attackerStorage";
import { countedBuildings } from "./trapReveal";

/**
 * The final `/base/save` of an attack, built from the session alone
 * (`docs/design/attack-flow.md` §5.2, §5.3, §6 WP6).
 *
 * Phase 1 is client-authoritative, as Flash is: the client computes the
 * outcome and reports it, and the server's attack-save path reads the same
 * keys it always has (`Save.attackSaveKeys`, `docs/server-api.md` "Save write
 * keys"). Every key here is what §5.2's table says the client computes it
 * from, and nothing is taken from anywhere but the session: its state, the
 * engine's {@link BattleState}, the fling log it accumulated, and the attack
 * load it was built from. Pure and DOM-free, so the payload is testable from
 * a fixture and the same builder serves a retry.
 *
 * Flash always sent the final save, whether or not anything was flung
 * (`ATTACK.End()` "saves if not already sent", `docs/specs/combat.md`
 * "Retreat"), and so does this: the save carrying `over` is what clears the
 * defender's `attackid` and ends the server's attack session, so an attack
 * with no fling still has to be closed.
 */

export interface AttackSaveOptions {
  /** Display names for the attack report; ids are used when absent. */
  readonly nameOf?: (id: string) => string;
}

/**
 * A missing battle or load is a programming error: the save is built only
 * once the session has ended, which needs both.
 */
const requireLoaded = (session: AttackSession) => {
  const load = session.attackLoad();
  const battle = session.battle();
  if (!load || !battle) throw new Error("buildAttackSave: the session was never loaded");
  return { load, battle };
};

/* ── Resources ──────────────────────────────────────────────────────────── */

/** Whole units; the engine carries fractions the server never stored. */
const wholeAmounts = (amounts: ResourceAmounts, sign: 1 | -1): Resources => {
  const out: Resources = {};
  for (const key of RESOURCE_KEYS) out[key] = sign * Math.floor(Math.max(0, amounts[key]));
  return out;
};

/**
 * `attackloot`: the gain, before the attacker's storage cap, which the server
 * applies as the loot lands (issue #166, `bankAttackLoot`).
 *
 * The gain alone, unlike Flash, which netted its bomb spend into this key
 * (`BASE.as:2859-2866`). The server charges each bomb from the fling log and
 * its own bomb table (issue #90, `server/src/services/base/combat/bombSpend.ts`),
 * so netting it here as well would charge every bomb twice.
 */
export const attackLootOf = (state: BattleState): Resources => wholeAmounts(state.loot, 1);

/**
 * `resources`: the defender's loss as a negative delta. The server honours
 * subtractions only (`defenderLootHandler.ts`), so the sign is the contract.
 */
export const defenderDeltaOf = (state: BattleState): Resources =>
  wholeAmounts(state.defenderLoss, -1);

/* ── Buildings ──────────────────────────────────────────────────────────── */

/**
 * `buildingdata` after the battle: the enemy yard as loaded, minus the traps
 * that fired. The server ignores every other change and honours only a trap's
 * absence (`buildingDataHandler.ts`), which is how it learns a trap went off.
 */
export const buildingDataAfter = (
  buildingdata: BuildingDataMap | null | undefined,
  firedTraps: readonly number[],
): BuildingDataMap => {
  const fired = new Set(firedTraps.map(String));
  const out: BuildingDataMap = {};
  for (const [key, building] of Object.entries(buildingdata ?? {})) {
    if (!fired.has(key)) out[key] = building;
  }
  return out;
};

/* ── Champions ──────────────────────────────────────────────────────────── */

/**
 * `attackerchampion`: the attacker's own champions, each flung one with its
 * health as the battle left it. An attack may field an ordinary champion and
 * Krallen (`AttackSession.championBlock`), so every entry is matched by type.
 * The server overwrites `userSave.champion` with this verbatim
 * (`baseSave.ts`), so it is the whole list, or nothing at all when the
 * attacker has none.
 */
export const attackerChampionsAfter = (
  champions: readonly ChampionSaveEntry[],
  championsHp: Readonly<Record<number, number>>,
): ChampionSaveEntry[] | undefined => {
  if (champions.length === 0) return undefined;
  return champions.map((champion) => {
    const hp = championsHp[champion.t];
    if (hp === undefined) return { ...champion };
    return { ...champion, hp: Math.max(0, Math.floor(hp)) };
  });
};

/**
 * `champion`: the defender's champions as loaded, each that defended from its
 * Champion Cage at the health the battle left it (issues #195, #310): the
 * first stored champion of each caged one's type. The server writes the
 * replay's figures and only compares these.
 */
export const defenderChampionsAfter = (
  champions: readonly ChampionSaveEntry[],
  caged: readonly { readonly t: number; readonly hp: number }[],
): ChampionSaveEntry[] => {
  const left = [...caged];
  return champions.map((champion) => {
    const at = left.findIndex((fought) => fought.t === champion.t);
    if (at < 0) return champion;
    const hp = (left.splice(at, 1)[0] as { readonly hp: number }).hp;
    return { ...champion, hp: Math.max(0, Math.floor(hp)) };
  });
};

/* ── The attacker's housing ─────────────────────────────────────────────── */

/**
 * `monsterupdate`: each source cell's housing blob (`RosterSource`, the
 * cell's whole `m`) with what was flung taken out, in cell order — a fling
 * spends the first cell's monsters first, then the next, the way the roster
 * was summed. Cells that held nothing of what was flung are still listed with
 * their blob untouched, because the server also clears that cell's damage
 * protection on the way through (`updateMonsters.ts`), as it did for Flash.
 * With no sources the key is `[]`, which the server reads as nothing to
 * update — the shape Flash sends before any fling.
 */
export const monsterUpdateOf = (
  sources: readonly RosterSource[],
  flung: Roster,
): { baseid: string; m: MonstersSave }[] => {
  const left: Record<string, number> = { ...flung };
  return sources.map((source) => {
    const stored = source.m["housed"];
    const housed: Record<string, number | undefined> = {
      ...((typeof stored === "object" && stored !== null ? stored : {}) as Record<
        string,
        number | undefined
      >),
    };
    for (const [id, count] of Object.entries(housed)) {
      const owed = left[id] ?? 0;
      if (owed <= 0 || typeof count !== "number") continue;
      const taken = Math.min(count, owed);
      housed[id] = count - taken;
      left[id] = owed - taken;
    }
    return { baseid: source.baseid, m: { ...source.m, housed } };
  });
};

/**
 * `attackersiege`: the attacker's siege inventory with one `quantity` taken
 * off each weapon per siege event in the log, which is what activating one
 * does in Flash (`SiegeWeapons.as:52-68`, `docs/specs/combat.md` "Siege
 * weapons"). The server overwrites `userSave.siege` with it verbatim, so it
 * is the whole inventory as loaded, or nothing when the attacker has none.
 */
export const attackerSiegeAfter = (
  siege: SiegeInventory | null | undefined,
  events: readonly FlingEvent[],
): SiegeInventory | undefined => {
  if (!siege) return undefined;
  const out: Record<string, unknown> = { ...siege };
  for (const event of events) {
    if (event.kind !== "siege") continue;
    const entry = out[event.weapon];
    if (typeof entry !== "object" || entry === null) continue;
    const quantity = (entry as { quantity?: unknown }).quantity;
    if (typeof quantity !== "number") continue;
    out[event.weapon] = { ...entry, quantity: Math.max(0, quantity - 1) };
  }
  return out;
};

/** What the log says was flung, summed per id. */
export const flungOf = (events: readonly FlingEvent[]): Roster => {
  const flung: Record<string, number> = {};
  for (const event of events) {
    if (event.kind !== "fling") continue;
    for (const [id, count] of Object.entries(event.monsters)) {
      if (count > 0) flung[id] = (flung[id] ?? 0) + count;
    }
  }
  return flung;
};

/**
 * Replays preload the sheets for each flung champion. Use the stored entry
 * where one exists, otherwise take the type and level from the recorded drop.
 * The drop carries the champion's combat state.
 */
export const flungChampionsOf = (events: readonly FlingEvent[], saved?: unknown): ChampionSaveEntry[] => {
  const stored: readonly unknown[] = Array.isArray(saved) ? saved : [];
  const champions: ChampionSaveEntry[] = [];
  const seen = new Set<number>();
  for (const event of events) {
    if (event.kind !== "fling" || !event.champion || seen.has(event.champion.t)) continue;
    const { t, l, pl, fb } = event.champion;
    seen.add(t);
    const entry = stored.find(
      (one): one is Record<string, unknown> =>
        typeof one === "object" && one !== null && (one as { t?: unknown }).t === t,
    );
    champions.push({
      ...entry,
      t,
      l: typeof entry?.l === "number" ? entry.l : l,
      hp: typeof entry?.hp === "number" ? entry.hp : 0,
      ft: typeof entry?.ft === "number" ? entry.ft : 0,
      fd: typeof entry?.fd === "number" ? entry.fd : 0,
      fb: typeof entry?.fb === "number" ? entry.fb : (fb ?? 0),
      pl: typeof entry?.pl === "number" ? entry.pl : (pl ?? 0),
      status: 0,
    });
  }
  return champions;
};

/* ── The report ─────────────────────────────────────────────────────────── */

// The report's words are the shared rules' (`rules/report.ts`), so the server
// writes the same text from its own replay (issue #23, C6).
export { clockOf, reportLine } from "@/game/combat/rules";

/**
 * `attackreport`: plain text, one line per fling, bomb, siege and retreat in
 * the log, then one line with the result (§7, Q5). The server builds its own
 * from its replay and writes that (issue #23, C6); this copy is what the save
 * carries for comparison.
 */
export const attackReportOf = (
  log: FlingLog,
  state: AttackSessionState,
  nameOf: (id: string) => string = (id) => id,
  defenderChampionsFell = 0,
): string =>
  attackReport(
    log.events,
    {
      tick: state.tick,
      left: state.endReason === "left",
      damagePercent: state.damagePercent,
      buildingsDestroyed: state.buildingsDestroyed,
      loot: state.loot,
      defenderChampionsFell,
    },
    nameOf,
  );

/* ── The payload ────────────────────────────────────────────────────────── */

/**
 * Builds the final save for an ended attack (§5.2's table, key by key).
 *
 * Also usable before the end for a checkpoint save, since every key is a
 * snapshot; `over` is set from the session's phase.
 */
export const buildAttackSave = (
  session: AttackSession,
  options: AttackSaveOptions = {},
): AttackSavePayload => {
  const { load, battle } = requireLoaded(session);
  const state = session.state();
  const battleState = battle.state();
  const log = session.flingLog();
  const damage = Math.round(state.damagePercent * 100) / 100;
  // A Descent yard or a Moloch tribe is an Inferno yard to the server, which derives no `destroyed` for it.
  const destroyed = combatKind(session.target) === "inferno" ? undefined : derivedDestroyed(damage, session.target.kind);
  const { roster } = session.target;
  const attackerchampion = attackerChampionsAfter(roster.champions, session.championsHpAfter());
  const attackersiege = attackerSiegeAfter(roster.siege, log.events);

  const payload: AttackSavePayload = {
    baseid: load.baseid,
    basesaveid: load.basesaveid,
    attackid: load.attackid ?? 0,
    over: state.phase === "ended",
    tick: battleState.tick,
    buildingdata: buildingDataAfter(load.buildingdata, battleState.firedTraps),
    buildinghealthdata: { ...battleState.health },
    damage,
    monsterupdate: monsterUpdateOf(roster.sources, flungOf(log.events)),
    attackloot: attackLootOf(battleState),
    resources: defenderDeltaOf(battleState),
    attackreport: attackReportOf(
      log,
      state,
      options.nameOf,
      battleState.defenderChampions.filter((caged) => caged.hp === 0).length,
    ),
    flinglog: log,
  };
  if (destroyed !== undefined) payload.destroyed = destroyed;
  // So the server's report says it too (issue #23, C6); the keepalive copy
  // (`forKeepalive`) carries it unchanged.
  if (state.endReason === "left") payload.left = true;
  // The defender's housing and champions go back as loaded: the session does
  // not dispatch bunker monsters (it passes the engine no `bunkers`), and the
  // engine does not fight the defender's champion, so neither changed. The
  // server honours only a lower champion hp anyway.
  if (load.monsters) payload.monsters = load.monsters;
  if (load.champion && load.champion.length > 0) {
    payload.champion = defenderChampionsAfter(load.champion, battleState.defenderChampions);
  }
  if (attackerchampion) payload.attackerchampion = attackerchampion;
  if (attackersiege) payload.attackersiege = attackersiege;
  return payload;
};

/**
 * `buildingdata.t` of the traps, the only buildings an attack save changes:
 * the Booby, the Heavy and Frostmaw's Ice Spike Trap (`damagePercent.ts`).
 */
const TRAP_TYPES: ReadonlySet<number> = new Set(RULES_TRAP_TYPES);

/**
 * The same save, slimmed to fit a keepalive request (issue #138): the browser
 * caps a body that outlives its page at 64 KB, and a large enemy yard's
 * `buildingdata` alone can take most of that. The server reads nothing of
 * `buildingdata` on an attack save but which traps are still there
 * (`buildingDataHandler.ts`), so only the traps that did not fire are kept.
 */
export const forKeepalive = (payload: AttackSavePayload): AttackSavePayload => {
  const buildingdata: BuildingDataMap = {};
  for (const [key, building] of Object.entries(payload.buildingdata ?? {})) {
    if (TRAP_TYPES.has(Number((building as { t?: unknown }).t))) buildingdata[key] = building;
  }
  return { ...payload, buildingdata };
};

/* ── The summary the end panel shows ────────────────────────────────────── */

export type OutcomeTone = "win" | "lose" | "neutral";

/** What the end-of-attack panel shows (§F6), read once at the end. */
export interface AttackSummary {
  readonly targetName: string;
  readonly kind: AttackTargetKind;
  readonly endReason: AttackEndReason | null;
  /**
   * The end panel's heading when the attack has its own (Flash's "Base
   * Destroyed!" or "Attack Ended" after a Moloch tribe); absent, the panel's
   * plain one.
   */
  readonly title?: string;
  readonly outcome: string;
  readonly tone: OutcomeTone;
  /** The damage that wins (a camp's or an outpost's 90%), the mark on the end window's bar; absent where damage does not decide it. */
  readonly winAt?: number;
  /**
   * A Moloch tribe from the Inferno map (Inferno WP 2.10): won on its Under
   * Hall, with Flash's words for the result.
   */
  readonly infernoTribe: boolean;
  readonly damagePercent: number;
  readonly buildingsDestroyed: number;
  readonly buildingsTotal: number;
  /**
   * What the attacker keeps: the loot up to the room in their storage
   * (issue #166, `attackerStorage.ts`), as the server will bank it. An
   * Inferno fight's goes to the Inferno purse in full, so it is all of it.
   */
  readonly loot: ResourceAmounts;
  /** What the attack brings home before the attacker's storage cap, the server's extras counted. */
  readonly lootTaken: ResourceAmounts;
  /** Tribe Plunder is part of the loot: the panel shows its chip. */
  readonly plundered?: boolean;
  /**
   * The fight was on an Inferno yard (a Descent yard, Inferno WP 1.13): its
   * loot is Bone, Coal, Sulfur and Magma, as Flash's `_resourceNames` were
   * for the yard it loaded.
   */
  readonly inferno: boolean;
  /** Monsters flung; champions are counted on their own. */
  readonly monstersSent: number;
  /** Monsters born on the field rather than flung: Slimeattikus Minis and zombies. */
  readonly monstersBorn: number;
  /** Monsters that died, of those sent and born; a champion is never one. */
  readonly monstersLost: number;
  /**
   * Each champion sent, by type and level, with its health at the end; empty
   * when none was. One at no health was beaten (`ChampionBase.as:778-785`).
   */
  readonly champions: readonly { readonly t: number; readonly l: number; readonly hp: number }[];
  readonly elapsedSeconds: number;
}

/**
 * "Bob's", and "Wild monsters'" for a name that ends in s: the end window
 * once read "Wild monsters's camp" (owner, desk 18 Dec 2026).
 */
export const possessive = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** The defender's main-yard protection threshold (`damageProtection.ts`). */
const MAIN_PROTECTION_DAMAGE = 50;

/**
 * The outcome in one line. A camp or an outpost is won at the takeover
 * threshold, which is what `destroyed` reports (`damagePercent.ts`); a main
 * yard has no win, only the damage dealt and whether it will earn the
 * defender protection (`damageProtection.ts`, ≥ 50% for 36 hours). A win
 * short of 100% leaves buildings standing, so it is "defeated", not
 * "destroyed" (#152).
 *
 * The guided start's practice camp (issue #227) is a camp by name already,
 * so it is "The practice camp", not "Practice camp's camp". Another player's
 * Inferno yard (WP 3.5) is "Bob's Inferno yard".
 */
export const describeOutcome = (
  kind: AttackTargetKind,
  name: string,
  damagePercent: number,
  practice = false,
  infernoYard = false,
): { outcome: string; tone: OutcomeTone; winAt?: number } => {
  // The damage is the end window's bar, with the win mark on it (owner, desk
  // 18 Dec 2026: "Change to progress bar"), so the line says no number.
  if (kind === "wild" || kind === "outpost") {
    const what = kind === "wild" ? "camp" : "outpost";
    const subject = practice ? "The practice camp" : `${possessive(name)} ${what}`;
    return damagePercent >= VICTORY_THRESHOLD
      ? {
          outcome: `Victory! ${subject} is ${damagePercent >= 100 ? "destroyed" : "defeated"}.`,
          tone: "win",
          winAt: VICTORY_THRESHOLD,
        }
      : { outcome: `${subject} still stands.`, tone: "lose", winAt: VICTORY_THRESHOLD };
  }
  const yard = `${possessive(name)} ${infernoYard ? "Inferno yard" : "yard"}`;
  return damagePercent >= MAIN_PROTECTION_DAMAGE
    ? { outcome: `Heavy damage to ${yard}.`, tone: "win" }
    : { outcome: `Damage dealt to ${yard}.`, tone: "neutral" };
};

/**
 * The outcome line for a Brukkarg event yard. Brukkarg War's is won at 90%
 * damage and nothing else (owner, 23 Dec 2026), the win mark on the bar.
 * Creature Carnage's is won as it always was, when the Town Hall falls
 * (`services/events/yards/`). `won` is the server's word, or the screen's
 *.
 */
export const eventYardOutcome = (
  event: YardEventKey,
  name: string,
  won: boolean,
  /** The bonus yard the win opened (Brukkarg War): news for the window's first line, always in sight. */
  bonusOpen?: number,
): { outcome: string; tone: OutcomeTone; winAt?: number } =>
  // The damage is the end window's bar (owner, desk 18 Dec 2026), so not said here.
  event === "brukwar"
    ? won
      ? { outcome: bonusOpen ? `Victory! Bonus ${bonusOpen} is open.` : `Victory! ${possessive(name)} yard is destroyed.`, tone: "win", winAt: VICTORY_THRESHOLD }
      : { outcome: `${possessive(name)} yard still stands. Deal ${VICTORY_THRESHOLD}% damage to win.`, tone: "lose", winAt: VICTORY_THRESHOLD }
    : won
    ? { outcome: `Victory! ${possessive(name)} Town Hall is down.`, tone: "win" }
    : { outcome: `${possessive(name)} Town Hall still stands. Bring it down to win.`, tone: "lose" };

/**
 * What the attack screen calls its target: "Kozu Tribe's camp", "Ann's
 * outpost", "Bob's yard" (#187). The guided start's practice camp (issue
 * #227) is a camp by name already: "The practice camp", or "the practice
 * camp" inside a sentence. A Moloch tribe is named for its band already:
 * "Moloch's Minions" (Inferno WP 2.10). Another player's Inferno yard is
 * "Bob's Inferno yard" (WP 3.5).
 */
export const targetLabel = (
  target: {
    readonly baseid: string;
    readonly kind: AttackTargetKind;
    readonly name: string;
    readonly mapversion?: number;
    readonly infernoTribe?: boolean;
    readonly infernoPlayer?: boolean;
  },
  sentenceStart = true,
): string => {
  if (isPracticeCamp(target)) return sentenceStart ? "The practice camp" : "the practice camp";
  if (target.infernoTribe) return target.name;
  if (target.infernoPlayer) return `${possessive(target.name)} Inferno yard`;
  const noun = target.kind === "wild" ? "camp" : target.kind === "outpost" ? "outpost" : "yard";
  return `${possessive(target.name)} ${noun}`;
};

export const summariseAttack = (session: AttackSession): AttackSummary => {
  const { load } = requireLoaded(session);
  const state = session.state();
  const { kind, name, roster } = session.target;
  const inferno = combatKind(session.target) === "inferno";
  // As the server lands it, its extras counted (`lootExtras.ts`).
  const loot = withLootExtras(state.loot, load.lootextras);
  const infernoTribe = session.target.infernoTribe === true;
  // A tribe is won on its Under Hall, not the damage (WP 2.10); the landing has the last word.
  const pitFloor = session.target.pitFloor;
  const outcome = pitFloor !== undefined
    ? pitOutcome(pitFloor, state.damagePercent)
    : infernoTribe
    ? tribeOutcome(underHallFallen(load.buildingdata, session.battle()?.state().health ?? {}))
    : session.target.eventYard
      ? eventYardOutcome(
          session.target.eventYard.event,
          name,
          session.target.eventYard.event === "brukwar"
            ? state.damagePercent >= VICTORY_THRESHOLD
            : underHallFallen(load.buildingdata, session.battle()?.state().health ?? {}),
        )
      : describeOutcome(kind, name, state.damagePercent, isPracticeCamp(session.target), session.target.infernoPlayer);
  // The report's monster rows, without the champions' (#22): the engine's
  // own kill count takes in a champion at no health, which was never flung
  // as a monster, and the Minis and zombies born on the field.
  const monsters = session.attackersAfter().filter((row) => !row.champion);
  const sum = (field: "sent" | "spawned" | "lost"): number =>
    monsters.reduce((total, row) => total + row[field], 0);
  return {
    targetName: name,
    kind,
    endReason: state.endReason,
    ...outcome,
    infernoTribe,
    damagePercent: state.damagePercent,
    buildingsDestroyed: state.buildingsDestroyed,
    // Traps left out, as on the status line (#72).
    buildingsTotal: countedBuildings(Object.values(load.buildingdata ?? {}).map((entry) => entry.t)),
    // The main yard's storage does not hold an Inferno fight's take.
    loot: inferno
      ? { ...loot }
      : keptLoot(loot, roster.resources, roster.storageCap ?? null, session.flingLog(), roster.champions),
    lootTaken: { ...loot },
    plundered: (load.lootextras?.plunder ?? 0) > 0,
    inferno,
    monstersSent: sum("sent"),
    monstersBorn: sum("spawned"),
    monstersLost: sum("lost"),
    champions: Object.entries(session.championsHpAfter()).map(([type, hp]) => {
      const t = Number(type);
      return { t, l: roster.champions.find((champion) => champion.t === t)?.l ?? 1, hp };
    }),
    elapsedSeconds: state.elapsedSeconds,
  };
};
