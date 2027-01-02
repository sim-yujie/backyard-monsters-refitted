import { isPlayerCell, type MapCell } from "@/api/types";
import type { OffsetCell } from "@/game/HexGrid";
import type { ZoneRecord, ZoneStore } from "../ZoneStore";
import type { Sight, SightPush } from "../Sight";
import { zoneChanges } from "./cellChanges";
import type { CellRings, RingTier } from "./CellRings";
import { LiveLink, MAX_WATCH, type LiveCellsFrame, type LiveLinkOptions, type LivePlace } from "./liveLink";

/**
 * The live map in Map Room 2 (beta 9, stages 1-2), between the connection
 * (`liveLink.ts`), the zone cache and what the player sees: pushed cells go
 * straight into the cache (`ZoneStore.applyLiveCells`); zones a push could not
 * complete, and pushed versions without cells, become re-asks of only those
 * zones (`pumpLive`: on screen only, spread out, batched). A pushed change
 * rings its changed cells and, when the open panel's cell is one, updates
 * the panel at once. A hidden tab ignores pushes; when it comes back it
 * catches up from the server's log (and the version check).
 */
/** While the connection is down, visible zones older than this are asked again (owner: 3-5 min). */
export const DOWN_REFRESH_SECONDS = 240;

export interface LiveUpdatesOptions {
  store: Pick<ZoneStore, "applyVersions" | "watchList" | "getCell" | "pumpLive" | "applyLiveCells" | "applyOwnCells" | "reaskOwners">;
  rings: Pick<CellRings, "add">;
  /** The fog of war: takes what the server pushes of it. */
  sight: Pick<Sight, "refresh" | "syncVersion" | "take">;
  /** The open panel's cell, if any, and how to hand it a live payload. */
  shownCell: () => OffsetCell | null;
  updateShown: (payload: MapCell | undefined) => void;
  /** How much a cell matters to the player, for which rings to keep when many run. */
  tierOf: (cell: OffsetCell, payload: MapCell | undefined) => RingTier;
  token: () => string | null;
  /** A Repeat plan of the player's was saved without this map. */
  onPlans?: () => void;
  link?: Partial<Pick<LiveLinkOptions, "socket" | "timers">>;
  /** True while the tab is hidden (default: `document.hidden`). */
  hidden?: () => boolean;
}

export class LiveUpdates {
  private link: LiveLink | null = null;
  private stopped = false;
  private sightDue = false;
  private readonly hidden: () => boolean;

  constructor(private readonly options: LiveUpdatesOptions) {
    this.hidden = options.hidden ?? (() => typeof document !== "undefined" && document.hidden);
  }

  /** True while connected: no timed re-asks then. */
  get up(): boolean {
    return this.link?.up ?? false;
  }

  /** The player's own cells are as they are now (`LiveLink.ownHeard`). */
  get ownHeard(): boolean {
    return this.link?.ownHeard ?? false;
  }

  /**
   * Connects (once the own yard load said where the socket server is). `from`: where the link of
   * this map's last visit had got to, to catch up from there.
   */
  start(url: string, from: LivePlace | null = null): void {
    if (this.stopped || this.link) return;
    this.link = new LiveLink({
      url,
      from,
      token: this.options.token,
      watchList: () => this.options.store.watchList(MAX_WATCH),
      onVersions: (pairs, all) => this.versions(pairs, all),
      onCells: (frame) => this.cells(frame),
      // Every own cell at once is the catch-up of a map opened again: taken by a hidden tab too.
      onOwn: (cells, all) => {
        if (!this.stopped && (all || !this.hidden())) this.options.store.applyOwnCells(cells);
      },
      onRedo: (owners) => {
        if (!this.stopped && this.options.store.reaskOwners(owners) > 0) void this.options.store.pumpLive();
      },
      onPlans: () => {
        if (!this.stopped) this.options.onPlans?.();
      },
      onSight: (push) => this.sightChanged(push),
      onSightVersion: (sv) => {
        if (this.stopped) return;
        if (this.hidden()) this.sightDue = true;
        else void this.options.sight.syncVersion(sv);
      },
      ...this.options.link,
    });
    this.link.start();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
  }

  /** The map closed. Returns where the link had got to, for the next visit. */
  stop(): LivePlace | null {
    const place = this.link?.place ?? null;
    this.stopped = true;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    this.link?.stop();
    this.link = null;
    return place;
  }

  viewChanged(): void {
    this.link?.viewChanged();
  }

  /** A version check now (the tab came back, the network came back). */
  check(): void {
    if (!this.hidden() && this.sightDue) this.refreshSight();
    this.link?.check();
  }

  private readonly onVisibility = (): void => {
    if (!this.hidden() && this.sightDue) this.refreshSight();
  };

  /** Back from a hidden tab: everything missed in one answer. */
  private refreshSight(): void {
    if (this.stopped) return;
    this.sightDue = false;
    void this.options.sight.refresh();
  }

  private sightChanged(push: SightPush): void {
    if (this.stopped) return;
    if (this.hidden()) this.sightDue = true;
    else this.options.sight.take(push);
  }

  /** A zone answer arrived; `live` when a push asked for it. */
  zoneArrived(zone: ZoneRecord, previous: ZoneRecord | undefined, live: boolean): void {
    if (!live || !previous || this.stopped) return;
    const changes = zoneChanges(zone.originX, zone.originY, previous.data, zone.data);
    if (!changes.length) return;
    const shown = this.options.shownCell();
    for (const change of changes) {
      const cell = { col: change.col, row: change.row };
      const payload = this.options.store.getCell(change.col, change.row);
      this.options.rings.add(cell, change.kind, this.options.tierOf(cell, payload));
      if (shown && shown.col === change.col && shown.row === change.row) this.options.updateShown(payload);
    }
  }

  /**
   * Pushed cells (stage 2): applied at once, no request; only zones that missed a push or hold a
   * cell the map cannot complete are asked again. A hidden tab takes nothing (it draws nothing),
   * and catches up from the server's log when it comes back. False when not taken.
   */
  private cells(frame: LiveCellsFrame): boolean {
    if (this.stopped) return false;
    if (!frame.rp && this.hidden()) return false;
    const asked = this.options.store.applyLiveCells(frame.z, frame.c, frame.rz, frame.ad);
    if (asked > 0) void this.options.store.pumpLive();
    return true;
  }

  private versions(pairs: [number, number][], all: boolean): void {
    if (this.stopped) return;
    // A hidden tab asks nothing (the old polling paused too); its focus check catches up.
    if (!all && this.hidden()) return;
    // A watch's answer (the catch-up after a reconnect, the 5-minute check) is due at once;
    // a push waits a random moment.
    if (this.options.store.applyVersions(pairs, all) > 0) void this.options.store.pumpLive();
  }
}

/** The ring tier for a cell: the player's own, the selected one, one in range, or far. */
export const ringTier = (
  cell: OffsetCell,
  payload: MapCell | undefined,
  selected: OffsetCell | null,
  inRange: (cell: OffsetCell) => boolean,
): RingTier => {
  if (payload && isPlayerCell(payload) && payload.mine === 1) return "own";
  if (selected && selected.col === cell.col && selected.row === cell.row) return "selected";
  return inRange(cell) ? "range" : "far";
};
