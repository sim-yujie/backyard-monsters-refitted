import { getSession } from "@/api/auth";
import { getAreas } from "@/api/maproom";
import type { BaseLoadResponse, Resources } from "@/api/types";
import type { MapAlliance } from "./mapAlliances";
import type { LivePlace } from "./live/liveLink";
import { timeArea } from "./openMarks";
import { Sight, type SightFetcher } from "./Sight";
import { ZoneStore, type ZoneError, type ZoneRecord } from "./ZoneStore";

/**
 * Map Room 2 kept in memory while the player is in a yard or a battle
 * (`docs/design/kept-map.md`): the zones, the fog of war sight, the live
 * map's place and the player's own yard as last read. The scene that draws
 * them comes and goes; this stays for the page's life, so the map is on
 * screen at once on the way back, and then only what moved on is asked for.
 *
 * Data only, never a picture: no Pixi and no DOM.
 *
 * It is one account's map of one world from one home cell. Another account,
 * another world or a moved main yard forgets all of it ({@link openKeptMap},
 * {@link KeptMap.takeOwnYard}); a new game version reloads the page, and this
 * with it.
 */

/**
 * A map closed for longer than this is forgotten: the server keeps whose
 * relation to the player changed for 12 hours (`liveZones.ts`, `RELATIONS_MS`).
 */
export const KEPT_MAX_MS = 11 * 60 * 60_000;

/** What the open map does with what arrives; none of it is called while the map is closed. */
export interface MapHost {
  onZone(zone: ZoneRecord, previous: ZoneRecord | undefined, live: boolean): void;
  onZoneRefreshed(zone: ZoneRecord): void;
  /** These zones are no longer held: the cache's cap, a sight change, or all of them. */
  onForgotten(zones: ZoneRecord[]): void;
  /** The sight changed, after {@link onForgotten}: what is in view is to be filled again. */
  onSightChanged(): void;
  onResources(resources: Resources, credits: number | undefined): void;
  onAlliance(id: number | null): void;
  onAllianceRoster(roster: MapAlliance[]): void;
  onError(error: ZoneError): void;
  onAuthFailure(): void;
}

const worldOf = (save: BaseLoadResponse): string => save.worldid ?? "";

/** Whose map it is, as the own-yard load says: the world, the main yard and the cell it stands on. */
export const mapKeyOf = (save: BaseLoadResponse): string =>
  [
    worldOf(save),
    save.baseid,
    save.homebase ? `${Number(save.homebase[0])},${Number(save.homebase[1])}` : "",
  ].join("|");

export interface KeptMapOptions {
  readonly userId: number | null;
  readonly store?: ZoneStore;
  readonly sightFetcher?: SightFetcher;
  /** ms since the epoch (tests). */
  readonly now?: () => number;
}

export class KeptMap {
  readonly userId: number | null;
  readonly sight: Sight;
  readonly store: ZoneStore;
  /** The live link's place, for the next one to go on from. */
  livePlace: LivePlace | null = null;
  /** The server's clock less this device's, seconds; null before an answer said. */
  clockOffset: number | null = null;

  private host: MapHost | null = null;
  private ownYard: BaseLoadResponse | null = null;
  private alliance: number | null | undefined;
  private readonly roster = new Map<number, MapAlliance>();
  private closedAt: number | null = null;
  private readonly now: () => number;

  constructor(options: KeptMapOptions) {
    this.userId = options.userId;
    this.now = options.now ?? Date.now;
    this.sight = new Sight({ ...(options.sightFetcher && { fetcher: options.sightFetcher }) });
    this.store =
      options.store ??
      new ZoneStore({
        // Each getareas call is timed for the open's summary (`openMarks.ts`).
        areasFetcher: (zones, sync) => timeArea(async () => (await getAreas(zones, sync)).areas),
      });
  }

  /** The own-yard load last read, or null before the first. */
  get save(): BaseLoadResponse | null {
    return this.ownYard;
  }

  /** The map was open before and can be shown from what is held. */
  get canShow(): boolean {
    return this.ownYard !== null && this.store.loadedZones > 0;
  }

  /** Closed too long to be caught up. */
  get tooOld(): boolean {
    return this.closedAt !== null && this.now() - this.closedAt > KEPT_MAX_MS;
  }

  /** A scene takes the map over: answers and failures go to it until {@link close}. */
  open(host: MapHost): void {
    // Before the scene hears of anything: a sight that moved as the map closed first drops the zones it changed.
    this.sight.setListener((keep, sv) => this.sightChanged(keep, sv));
    this.host = host;
    this.store.reopen({
      onZone: (zone, previous, live) => host.onZone(zone, previous, live === true),
      onZoneRefreshed: (zone) => host.onZoneRefreshed(zone),
      onEvict: (zones) => host.onForgotten(zones),
      onResources: (resources, credits) => host.onResources(resources, credits),
      onAlliance: (id) => {
        this.alliance = id;
        host.onAlliance(id);
      },
      onAllianceRoster: (roster) => {
        for (const one of roster) this.roster.set(one.id, one);
        host.onAllianceRoster(roster);
      },
      onError: (error) => host.onError(error),
      onAuthFailure: () => host.onAuthFailure(),
      skipZone: (zone) => this.sight.isZoneFullyFogged(zone),
      onSightVersion: (sv) => void this.sight.syncVersion(sv),
    });
  }

  /**
   * Hands a fresh scene everything held, as if it had just arrived. What only
   * the clock changes is put right first: a camp that regrew, a shield or a
   * truce that ran out while the map was closed never shows as it was.
   */
  show(): void {
    const host = this.host;
    if (!host) return;
    if (this.alliance !== undefined) host.onAlliance(this.alliance);
    if (this.roster.size > 0) host.onAllianceRoster([...this.roster.values()]);
    this.store.settleDue(this.serverNow());
    for (const zone of this.store.loadedZoneRefs()) host.onZone(zone, undefined, false);
  }

  /**
   * Asks for the zones of the player's own cells: for a map opened again whose
   * live link did not bring them (`live.watch` `own`). Their armies and
   * resources change without moving a zone's version, as only their owner sees them.
   */
  refreshOwn(): void {
    for (const id of this.store.ownZoneIds()) this.store.invalidateZone(id);
  }

  /**
   * Takes a fresh own-yard load. When it is another world's, or the main yard
   * is not the one or not where it was, everything held is forgotten; returns
   * whether it was. `inUse`: the player moved the main yard on the open map,
   * which hears what that changed as it happens, so its zones stay.
   */
  takeOwnYard(save: BaseLoadResponse, inUse = false): boolean {
    const before = this.ownYard;
    this.ownYard = save;
    if (!before) return false;
    const other = inUse ? worldOf(before) !== worldOf(save) : mapKeyOf(before) !== mapKeyOf(save);
    if (other) this.forgetZones();
    return other;
  }

  /** The scene closed: nothing is drawn or asked from here on; what is held stays. */
  close(livePlace: LivePlace | null): void {
    this.host = null;
    this.store.stop();
    this.sight.setListener(null);
    if (livePlace) this.livePlace = livePlace;
    this.closedAt = this.now();
  }

  /** The server's time now, unix seconds. */
  private serverNow(): number {
    return this.now() / 1000 + (this.clockOffset ?? 0);
  }

  private forgetZones(): void {
    const zones = [...this.store.loadedZoneRefs()];
    this.store.dropAll();
    this.livePlace = null;
    this.roster.clear();
    this.host?.onForgotten(zones);
  }

  /**
   * "No memory" (owner decision, `docs/design/fog-of-war.md` §6): every zone
   * whose cells may have gained or lost sight is dropped, map open or closed.
   * Zones the change cannot reach stay.
   */
  private sightChanged(keep: (zone: ZoneRecord) => boolean, sv: string): void {
    const dropped = this.store.applySight(keep, sv);
    if (!this.host) return;
    this.host.onForgotten(dropped);
    this.host.onSightChanged();
  }
}

let kept: KeptMap | null = null;

/** This account's kept map, or a new empty one: for another account, signed out, or closed too long. */
export const openKeptMap = (userId: number | null = getSession()?.userId ?? null): KeptMap => {
  if (!kept || userId === null || kept.userId !== userId || kept.tooOld) kept = new KeptMap({ userId });
  return kept;
};

/** Forgets the kept map (tests). */
export const forgetKeptMap = (): void => {
  kept = null;
};
