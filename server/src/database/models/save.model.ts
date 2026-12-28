import { Entity, Property, PrimaryKey, OneToOne, Index, BeforeCreate, BeforeUpdate } from "@mikro-orm/decorators/es";
import { EntityManager, PostgreSqlDriver } from "@mikro-orm/postgresql";
import { FrontendKey } from "../../utils/FrontendKey.js";
import { getDefaultBaseData } from "../../game-data/getDefaultBaseData.js";
import { User } from "./user.model.js";
import { BaseType } from "../../enums/Base.js";
import { WorldMapCell } from "./worldmapcell.model.js";
import { BigIntType, type Opt, PrimaryKeyProp, UniqueConstraintViolationException } from "@mikro-orm/core";
import type { AttackDetails } from "../../controllers/base/load/modes/baseModeAttack.js";
import type { Stats } from "../../types/Stats.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { BuildingDataMap, BuildingHealthData, FiredTrap, OutpostIncomeData } from "../../types/BuildingData.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { townHallColumnValue } from "../../services/yard/townHallColumn.js";
import { empirePointsColumnValue } from "../../services/base/calculateEmpirePoints.js";
import { clockForWrite, storedClockOf, TIMER_COLUMNS, type StoredClock } from "../../services/yard/clock/stored.js";
import { yardClockConfig } from "../../config/YardClockConfig.js";
import { OUTPOST_POINTS_RULES, storedOutpostPoints } from "../../services/maproom/v2/outpostPoints.js";

const NEXT_USER_BASEID = `SELECT nextval('bym.user_baseid_seq') AS baseid`;

/** A write of any of these stores a new clock; the trigger of `20270210_AddYardClock` watches the same ones. */
const CLOCK_TRIGGERS = [...TIMER_COLUMNS, "type"] as const;

/** The yards whose buildings have jobs and repairs. */
const CLOCK_YARDS: ReadonlySet<string> = new Set([BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO]);

@Index({ properties: ["type", "worldid", "userid"] })
@Index({ properties: ["userid", "type"] })
@Entity({ tableName: "save" })
export class Save {

  [PrimaryKeyProp]?: "basesaveid";

  // IDs & Foreign Keys
  @FrontendKey
  @PrimaryKey({ autoincrement: true, type: 'number' })
  basesaveid!: number;

  @Index()
  @FrontendKey
  @Property({ type: 'string', default: "0" })
  baseid!: Opt<string>;

  @OneToOne({
    nullable: true,
    orphanRemoval: true,
    inversedBy: "save",
    entity: () => WorldMapCell,
  })
  cell?: WorldMapCell | null;

  @FrontendKey
  @Property({ type: new BigIntType('number'), default: 0 })
  homebaseid!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number' })
  userid!: number;

  @FrontendKey
  @Property({ type: 'number' })
  saveuserid!: number;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  attackid!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  id!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  baseid_inferno!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  wmid!: Opt<number>;

  // Primatives
  @Index()
  @FrontendKey
  @Property({ type: 'string', default: "main" })
  type!: Opt<string>;

  @FrontendKey
  @Property({ type: 'number' })
  createtime!: number;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  savetime!: Opt<number>; // Updates each time a save is triggered

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  seed!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  bookmarked!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  fan!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  emailshared!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  unreadmessages!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  giftsentcount!: Opt<number>;

  @FrontendKey
  @Property({ type: 'boolean', default: false })
  canattack!: Opt<boolean>;

  @FrontendKey
  @Property({ type: 'string', nullable: true })
  fbid?: string | null;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  fortifycellid!: Opt<number>;

  @FrontendKey
  @Property({ type: 'string' })
  name!: string;

  @FrontendKey
  @Property({ type: 'number', default: 1 })
  level!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  catapult!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  flinger!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  destroyed!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  damage!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  locked!: Opt<number>;

  @FrontendKey
  @Property({ type: 'string', default: "0" })
  points!: Opt<string>;

  @FrontendKey
  @Property({ type: 'string', default: "0" })
  basevalue!: Opt<string>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  tutorialstage!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 1 })
  protected!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  lastupdate!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  usemap!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', check: "credits >= 0" })
  credits!: number;

  @FrontendKey
  @Property({ columnType: "jsonb" })
  champion: Opt<ChampionData[]> = [];

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  empiredestroyed!: Opt<number>;

  @FrontendKey
  @Property({ type: 'string', nullable: true })
  worldid?: string | null;

  @Property({ type: 'number', default: MapRoomVersion.V1 })
  mapversion: Opt<number> = MapRoomVersion.V1;

  @Property({ type: 'boolean', default: false })
  mr2upgraded: Opt<boolean> = false;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  event_score!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  chatenabled!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  relationship!: Opt<number>;

  // Client save primitives
  @FrontendKey
  @Property({ type: 'number', default: 0 })
  timeplayed!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 128 })
  version!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  clienttime!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  baseseed!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  healtime!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  empirevalue!: Opt<number>;

  @FrontendKey
  @Property({ type: 'string', default: "basename" })
  basename!: Opt<string>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  over!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  protect!: Opt<number>;

  @Property({ type: 'string', nullable: true })
  lastattackername?: string | null;

  @FrontendKey
  @Property({ type: 'number', default: 0 })
  purchasecomplete!: Opt<number>;

  @FrontendKey
  @Property({ type: 'number', nullable: true })
  cantmovetill?: number | null;

  /**
   * When "Move to a random spot" last moved this main yard, unix seconds
   * (issue #366, `randomMoveRules.ts`). Sent to the client for the Map Room's
   * week-long cooldown; only the server writes it.
   */
  @FrontendKey
  @Property({ type: 'number', nullable: true })
  randommoveat?: number | null;

  /**
   * When this main yard's one free move onto an own outpost ends, unix seconds
   * (patch 13.1, `relocateRules.ts` `freeMoveEnds`). Given to everyone on Map
   * Room 2 by the migration that added it; null once used, and for everybody
   * else. Not a {@link FrontendKey}: only the owner is told (`mapSaveData.ts`),
   * and only the server writes it.
   */
  @Property({ type: 'number', nullable: true })
  freemoveuntil?: number | null;

  // Attack Objects
  @FrontendKey
  @Property({ columnType: "jsonb" })
  attacks: Opt<AttackDetails[]> = [];

  // MR3 specific Objects
  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  buildingkeydata?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  buildinghealthdata?: BuildingHealthData | null = {};

  // Objects
  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  buildingdata?: BuildingDataMap | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  researchdata?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  stats?: Stats | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  academy?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  rewards?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  aiattacks?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  monsters?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  resources?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  iresources?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  lockerdata?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  events?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  inventory?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  monsterbaiter?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  loot?: JsonObject | null = {};

  @FrontendKey
  @Property({ type: "text", nullable: true })
  attackreport?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  storedata?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  coords?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  quests?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  player?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", type: "json", nullable: true })
  krallen?: JsonObject | null = null;

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  siege?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  buildingresources?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  mushrooms?: JsonObject | null = {};

  /**
   * Traps that fired and were removed, newest last, so the Yard Planner can
   * offer to put them back where they were.
   *
   * Written only by `buildingDataHandler.ts` (as an attack drops a trap) and by
   * the planner's re-arm route (as one is rebuilt). Deliberately absent from
   * {@link Save.saveKeys}: a client must never be able to write it, or it could
   * mint itself free trap positions. `@FrontendKey` so it still rides out on
   * `/base/load`.
   */
  @FrontendKey
  @Property({ columnType: "jsonb", defaultRaw: "'[]'" })
  firedtraps: Opt<FiredTrap[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  frontpage?: JsonObject | null = {};

  /**
   * The new-player tutorial's record: the guided start's step and grant
   * ledger, the practice camp, Goals, counters and tips seen
   * (`services/onboarding/state.ts`, `docs/design/tutorial.md` §8.1). Main
   * saves only; `NULL` reads as a legacy save.
   *
   * Server-only. Not a `@FrontendKey`, so no load carries it as it is (the
   * owner's own load sends a summary instead), and in neither
   * {@link Save.saveKeys} nor {@link Save.attackSaveKeys}, so `/base/save`
   * can never write it: it holds what the tutorial has granted.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  onboarding?: JsonObject | null = null;

  /**
   * The achievements' record: stats, unlocks, the Shiny each paid and whether
   * its pop-up was seen (`services/achievements/state.ts`,
   * `docs/design/achievements.md` §6). Main saves only; `NULL` means never
   * worked out, which the first evaluation backfills.
   *
   * Server-only, like {@link Save.onboarding}: not a `@FrontendKey`, and in
   * neither {@link Save.saveKeys} nor {@link Save.attackSaveKeys}, so
   * `/base/save` can never write it: it decides what Shiny is paid.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  achievements?: JsonObject | null = null;

  /**
   * The daily login card, daily quests and weekly quests
   * (`services/quests/state.ts`); not Flash's one-time `quests` above. Main saves only; `NULL` until the first
   * quests are picked. Server-only like {@link Save.achievements}: it decides
   * what Shiny is paid, so `/base/save` can never write it.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  dailyquests?: JsonObject | null = null;

  /**
   * The Notice Board's record (beta 12, `services/noticeBoard/state.ts`): the
   * UTC day it last opened by itself, the poster keys seen, where "while you
   * were away" starts. Main saves only; `NULL` until the board's first read.
   * Server-only like {@link Save.dailyquests}: `/base/save` can never write it.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  noticeboard?: JsonObject | null = null;

  /**
   * When a login tip was last on the player's screen, and each kind of tip
   * (beta 13, `services/loginTip/loginTip.ts`). Main saves only; `NULL` until
   * the first. Server-only like {@link Save.noticeboard}: `/base/save` can
   * never write it.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  logintip?: JsonObject | null = null;

  @Property({ type: Date })
  takeoverDate: Opt<Date> = new Date();

  @Property({ type: Date })
  createdAt: Opt<Date> = new Date();

  @Property({ type: Date, onUpdate: () => new Date() })
  lastupdateAt: Opt<Date> = new Date();

  // Client save objects
  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  attackloot?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  lootreport?: JsonObject | null = {};

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  attackersiege?: JsonObject | null = {};

  // Arrays
  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  monsterupdate?: JsonObject | null = [];

  // The Yard Planner's saved layouts (up to ~260 KB): never sent with a base
  // load or save reply, owner included. Only the planner's own routes read them
  // (`controllers/yardplanner`), Flash's `gettemplates` among them.
  @Property({ columnType: "jsonb", nullable: true })
  savetemplate: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  updates: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  effects: Opt<(string | number)[][]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  homebase: string[] | null = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  outposts: Opt<[number, number, string][]> = [];

  /**
   * Which outpost Starter Kit (`game-data/starterKits.ts`) this row's buildings
   * were last replaced with: 1 Regular, 2 Mega, 3 Ultra, 0 for never (issue
   * #334, the map's kit tint and kit filter). Not sent to the client through
   * `yardState` - `getArea`'s outpost cells carry it as `kit` instead, since it
   * is read on the map, not in the yard.
   */
  @Property({ type: "number", default: 0 })
  starterkit!: Opt<number>;

  /**
   * An outpost's main points (`points` on its owner's main row) that its
   * owner earned there by building, upgrading or fortifying a building the
   * empire board counts (patch 8.1, owner's fix C, 20 Nov 2026). The board
   * takes it off the outpost's points so no level counts twice
   * (`services/maproom/v2/outpostPoints.ts`, `outpostEarned.ts`). 0 on every
   * other yard, and on an outpost just taken over. Server-only, never sent
   * to the client.
   */
  @Property({ type: new BigIntType("number"), default: 0 })
  mainpointsearned!: Opt<number>;

  /**
   * The Hatchery Control Centre's presets (beta 9, `services/yard/hccPresets.ts`):
   * `{ home, out }`, the main yard's list and the one every outpost shares, each
   * up to six presets of `[monster, count]` stacks in the order they are sent.
   * Kept on the main row (a pool field, `poolView.ts`), so an outpost reads and
   * writes the player's one copy. Written only by the preset route; sent to the
   * owner only (`mapSaveData.ts`), never to anyone viewing the yard.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  hccpresets?: JsonObject | null = null;

  /**
   * The main yard's Town Hall level, 0 for none (`services/yard/townHallColumn.ts`).
   * Kept in step with `buildingdata` by {@link Save.syncTownHallLevel} on every
   * insert and every update that touches `buildingdata`, so no write path has
   * to remember it. `getArea` sends it as `th` on home cells (the map draws that
   * level's hall) without loading the blob. Not a `@FrontendKey`.
   */
  @Property({ type: "number", default: 0 })
  thlevel!: Opt<number>;

  @BeforeCreate()
  @BeforeUpdate()
  syncTownHallLevel(args?: { changeSet?: { payload?: Record<string, unknown> } }): void {
    const payload = args?.changeSet?.payload;
    if (payload && !("buildingdata" in payload)) return;
    this.thlevel = townHallColumnValue(this.buildingdata);
  }

  /**
   * An outpost's income slice, `{ v, b }`: its `buildingdata` without the
   * entries the outpost income can never count, which the payout reads instead
   * of the whole layout (`services/maproom/v2/autobank.ts`, `outpostIncomes`).
   * NULL on every other row. Written only by the database: the trigger from
   * migration `20261211_AddOutpostIncomeData` works it out on every insert and
   * every update that sets `buildingdata` or `type`, so the code never sets
   * it. Lazy, so only a query that names it reads it; never sent to the client.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true, lazy: true })
  incomedata?: OutpostIncomeData | null;

  /** Trigger-maintained Flinger clock snapshot; explicitly selected only. */
  @Property({ type: "json", columnType: "jsonb", nullable: true, lazy: true })
  flingerdata?: import("../../services/yard/flingerData.js").FlingerData | null;

  /**
   * An outpost's map slice, `{ v, b }`: its `buildingdata` with only the
   * entries its army catch-up and its worker read, which the owner's map
   * reads instead of the whole layout (`services/maproom/v2/ownOutpostsNow.ts`).
   * NULL on every other row. Written only by the database: the trigger from
   * migration `20261225_AddOutpostMapData` works it out on every insert and
   * every update that sets `buildingdata` or `type`, so the code never sets
   * it. Lazy, so only a query that names it reads it; never sent to the client.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true, lazy: true })
  mapdata?: import("../../services/maproom/v2/ownOutpostsNow.js").OutpostMapData | null;

  /**
   * Empire points (`points` + `basevalue`, the Flash score from
   * `client/scripts/BASE.as:4835-4877`), whole, so the leaderboard can order
   * main yards by an index rather than casting two strings on every row
   * (`services/leaderboard/empireBoard.ts`). Kept in step by
   * {@link Save.syncEmpirePoints}. Not a `@FrontendKey`.
   */
  @Property({ type: new BigIntType("number"), default: 0 })
  empirepoints!: Opt<number>;

  /**
   * When `empirepoints` last changed, unix seconds: the leaderboard's tie
   * break, so of two players on the same score the one who reached it first
   * ranks higher. 0 until worked out.
   */
  @Property({ type: "number", default: 0 })
  empirepointsat!: Opt<number>;

  @BeforeCreate()
  @BeforeUpdate()
  syncEmpirePoints(args?: { changeSet?: { payload?: Record<string, unknown> } }): void {
    const payload = args?.changeSet?.payload;
    if (payload && !("points" in payload) && !("basevalue" in payload)) return;
    const total = empirePointsColumnValue(this.points, this.basevalue);
    if (payload && total === this.empirepoints) return;
    this.empirepoints = total;
    this.empirepointsat = Math.floor(Date.now() / 1000);
  }

  /**
   * An outpost's leaderboard points, `outpostPoints(buildingdata)`, before the
   * main points it already paid come off (patch 11.10;
   * `services/maproom/v2/outpostPoints.ts`). Stored so the empire board, the
   * profile and the daily scan add whole numbers up in SQL instead of reading
   * every outpost's layout (`outpostPointsStore.ts`). NULL until worked out,
   * and on every row that is not an outpost; a NULL row is worked out at the
   * next read. Kept in step by {@link Save.syncOutpostPoints}. Server-only,
   * not a `@FrontendKey`.
   */
  @Property({ type: new BigIntType("number"), nullable: true })
  outpostpoints?: number | null;

  /**
   * The rules fingerprint `outpostpoints` was worked out under
   * (`OUTPOST_POINTS_RULES`); a row on another fingerprint counts as not
   * worked out, so stored points follow a change to the outpost cost table.
   */
  @Property({ type: "number", nullable: true })
  outpostpointsrules?: number | null;

  /**
   * Works {@link Save.outpostpoints} out on every insert, and on every update
   * that writes `buildingdata` or `type`: every path that changes an
   * outpost's buildings (builds, upgrades, fortifies, walls, Starter Kits,
   * catch-ups, battles, takeovers, the client's save) flushes the row through
   * the ORM, so none of them has to remember it. Both columns are put in the
   * update's SET even when unchanged, so the points written always belong to
   * the layout written beside them. A row whose `type` was not loaded is
   * worked out as an outpost (harmless on any other row: only outpost rows
   * are summed). An update that writes `type` but not `buildingdata` (a
   * takeover turning a yard into an outpost) may not have the layout loaded,
   * so it leaves the points NULL, to be worked out at the next read.
   */
  @BeforeCreate()
  @BeforeUpdate()
  syncOutpostPoints(args?: { changeSet?: { payload?: Record<string, unknown> } }): void {
    const payload = args?.changeSet?.payload;
    if (payload && !("buildingdata" in payload) && !("type" in payload)) return;
    const outpost = this.type === undefined || this.type === BaseType.OUTPOST;
    const layoutKnown = !payload || "buildingdata" in payload;
    this.outpostpoints = outpost && layoutKnown ? storedOutpostPoints(this.buildingdata) : null;
    this.outpostpointsrules = outpost && layoutKnown ? OUTPOST_POINTS_RULES : null;
    if (payload) {
      payload.outpostpoints = this.outpostpoints;
      payload.outpostpointsrules = this.outpostpointsrules;
    }
  }

  /**
   * The yard's clock (`services/yard/clock/stored.ts`,
   * `docs/design/yard-clock.md` §7): what is under way or damaged, by the
   * second it ends, beside the old fields it is worked out from. Written by
   * {@link Save.syncYardClock} with every write of those while
   * `YARD_CLOCK_STORE` is on, cleared by a trigger on any other
   * (`20270210_AddYardClock`), and NULL then: the row is read from its old
   * fields. Server-only, not a `@FrontendKey`: it says when a job ends.
   */
  @Property({ type: "json", columnType: "jsonb", nullable: true })
  yardclock?: StoredClock | null;

  /**
   * Stores the clock of the row being written, in the same statement as the
   * fields it comes from. A row read without some of them, or one that has no
   * jobs (a wild camp), stores none.
   */
  @BeforeCreate()
  @BeforeUpdate()
  syncYardClock(args?: { changeSet?: { payload?: Record<string, unknown> } }): void {
    if (!yardClockConfig.store) return;
    const payload = args?.changeSet?.payload;
    if (payload && !CLOCK_TRIGGERS.some((column) => column in payload)) return;
    const whole = CLOCK_YARDS.has(this.type) && TIMER_COLUMNS.every((column) => this[column] !== undefined);
    const clock = whole ? storedClockOf(this, Date.now()) : null;
    this.yardclock = payload ? clockForWrite(clock, this, payload) : clock;
    if (payload) payload.yardclock = this.yardclock;
  }

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  wmstatus: Opt<number[][]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  chatservers: Opt<string[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  achieved: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  gifts: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  sentinvites: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  sentgifts: Opt<any[]> = [];

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  fbpromos: Opt<any[]> = [];

  /**
   * The keys a `/base/save` may write. `protected` and `locked` are in neither
   * list (issue #182): they decide whether a yard can be attacked or taken
   * over, so only the server sets them (`damageProtection.ts`, the store's
   * protection items, a takeover). Flash never sends either (`BASE.as` Save).
   * `aiattacks` is not either (#226): the wild monster raid schedule is the
   * server's (`services/raids/raidSchedule.ts`), though Flash still sends it.
   */
  public static saveKeys: Extract<keyof Save, string>[] = [
    "buildingdata",
    "buildingkeydata",
    "researchdata",
    "stats",
    "rewards",
    "tutorialstage",
    "monsters",
    "resources",
    "iresources",
    "lockerdata",
    "events",
    "inventory",
    "monsterbaiter",
    "mushrooms",
    "monsterupdate",
    "buildinghealthdata",
    "frontpage",
    "academy",
    "loot",
    "storedata",
    "coords",
    "quests",
    "player",
    "krallen",
    "siege",
    "buildingresources",
    "attackloot",
    "lootreport",
    "attackersiege",
    "updates",
    "effects",
    "homebase",
    "outposts",
    "wmstatus",
    "chatservers",
    "achieved",
    "attacks",
    "gifts",
    "sentinvites",
    "sentgifts",
    "fbpromos",
    "level",
    "catapult",
    "flinger",
    "destroyed",
    "damage",
    "champion",
    "over",
    "usemap",
    "basevalue",
    "empirevalue",
    "points",
    "tutorialstage",
  ];

  /**
   * The keys an attack save may write onto the defender's row. The defender's
   * `monsters` is not one of them: an attack changes nobody's housing, and the
   * client's copy used to be written as sent, so one save could wipe a yard's
   * monsters and hatcheries (issue #23, C2).
   */
  public static attackSaveKeys: Extract<keyof Save, string>[] = [
    "destroyed",
    "damage",
    "champion",
    "over",
    "buildingdata",
    "buildinghealthdata",
    "buildingresources",
    "attackreport",
    "attackersiege",
  ];

  public static createMainSave = async (em: EntityManager<PostgreSqlDriver>, user: User) => {
    try {
      const baseSave = em.create(Save, getDefaultBaseData(user, BaseType.MAIN));

      const [result] = await em.execute<[{ baseid: string }]>(NEXT_USER_BASEID);
      const baseid = result.baseid;

      baseSave.baseid = baseid;
      baseSave.homebaseid = parseInt(baseid, 10);

      em.persist(baseSave);
      await em.flush();
    } catch (err) {
      if (!(err instanceof UniqueConstraintViolationException)) throw err;
    }

    const mainSave = await em.findOneOrFail(Save, { userid: user.userid, type: BaseType.MAIN });

    user.save = mainSave;
    em.persist(user);
    await em.flush();

    return mainSave;
  };

  public static createInfernoSave = async (em: EntityManager<PostgreSqlDriver>, user: User) => {
    const save = user.save!;
    const infernoSave = em.create(Save, getDefaultBaseData(user, BaseType.INFERNO));

    const [result] = await em.execute<[{ baseid: string }]>(NEXT_USER_BASEID);
    const baseid = result.baseid;

    infernoSave.type = BaseType.INFERNO;
    infernoSave.baseid = baseid;
    infernoSave.homebaseid = parseInt(baseid, 10);
    infernoSave.stats = save.stats;
    infernoSave.worldid = save.worldid;
    infernoSave.credits = 0;
    save.iresources = {
      r1: 59168,
      r2: 60090,
      r3: 59849,
      r4: 55864,
    };

    user.infernosave = infernoSave;
    em.persist(infernoSave);
    await em.flush();

    return infernoSave;
  };
}
