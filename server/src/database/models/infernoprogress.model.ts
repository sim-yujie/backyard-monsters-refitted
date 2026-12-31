import { Entity, PrimaryKey, Property } from "@mikro-orm/decorators/es";
import { type Opt, PrimaryKeyProp } from "@mikro-orm/core";

/**
 * How far a player is on the way into the Inferno (`docs/design/inferno.md`
 * §3.1; migration `20261025_CreateInfernoProgressTable.ts`): the cave's
 * emergence level, the Descent, the captured Inferno yard and Korath. One row
 * per player, made the first time something is written; no row reads as
 * {@link NO_INFERNO_PROGRESS} (`services/inferno/infernoProgress.ts`).
 *
 * Server-only: no property is a `@FrontendKey`, and no client route writes
 * it. `GET /bm/inferno/state` answers a view of it.
 */
@Entity({ tableName: "inferno_progress" })
export class InfernoProgress {
  [PrimaryKeyProp]?: "userid";

  @PrimaryKey({ type: "number", autoincrement: false })
  userid!: number;

  /** The cave's level, 0-5: one per emergence raid. */
  @Property({ type: "number", columnType: "smallint", default: 0 })
  emergence_level: Opt<number> = 0;

  /**
   * When the cave last went up a level, moved on to its Moloch raid's landing
   * once that lands (patch 7.12): the next rise waits 23 hours from it. Null
   * before the first.
   */
  @Property({ type: Date, nullable: true })
  emergence_last_at?: Date | null;

  /**
   * The cave level whose Moloch raid was raised but has not landed yet, or
   * null: the next main-yard load plays that stage again (patch 7.12).
   */
  @Property({ type: "number", columnType: "smallint", nullable: true })
  emergence_pending?: number | null;

  /** The 13 Descent yards, in order: 1 once beaten. Shorter while not all were attacked. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'[]'::jsonb" })
  descent_destroyed: Opt<number[]> = [];

  /** The best damage (0-100) reached on each Descent yard, in order. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'[]'::jsonb" })
  descent_best: Opt<number[]> = [];

  /**
   * What each Descent yard not yet beaten kept from the attacks on it, by base
   * id: `{ health, looted }` (migration `20261026_AddDescentYardsToInfernoProgress.ts`),
   * and since patch 9.7 the `monsters` it still defends with.
   */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'{}'::jsonb" })
  descent_yards: Opt<
    Record<string, { health: Record<string, number>; looted: Record<string, number>; monsters?: Record<string, number> }>
  > = {};

  /** When the 13th Descent yard fell; null until then. */
  @Property({ type: Date, nullable: true })
  descent_passed_at?: Date | null;

  /** The player's Inferno yard, made at the capture; null until then. */
  @Property({ type: "string", columnType: "varchar(255)", nullable: true })
  inferno_baseid?: string | null;

  /** When owning an Inferno yard unlocked Korath (owner I10). */
  @Property({ type: Date, nullable: true })
  korath_unlocked_at?: Date | null;

  /** When the player was told Korath is unlocked. */
  @Property({ type: Date, nullable: true })
  korath_notice_at?: Date | null;

  /** The one-time story popups shown, by key: unix seconds each was shown. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'{}'::jsonb" })
  popups_seen: Opt<Record<string, number>> = {};

  /** When the pit raid was won and the Cinder Pit opened (beta 12, `services/inferno/pit.ts`); null until then. */
  @Property({ type: Date, nullable: true })
  pit_opened_at?: Date | null;

  /** The pit raid's tries: `{ tries, lastAt, best }` (migration `20261226_AddPitToInfernoProgress.ts`). */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'{}'::jsonb" })
  pit_raid: Opt<Record<string, number>> = {};

  /** The pit floors, in order: 1 once cleared. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'[]'::jsonb" })
  pit_destroyed: Opt<number[]> = [];

  /** The best damage (0-100) reached on each pit floor, in order. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'[]'::jsonb" })
  pit_best: Opt<number[]> = [];

  /** What each pit floor not yet cleared kept from the attacks on it, by base id (as `descent_yards`). */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'{}'::jsonb" })
  pit_yards: Opt<
    Record<string, { health: Record<string, number>; looted: Record<string, number>; monsters?: Record<string, number> }>
  > = {};

  /** The pit milestones paid, by floor number: unix seconds each. */
  @Property({ type: "json", columnType: "jsonb", defaultRaw: "'{}'::jsonb" })
  pit_rewards: Opt<Record<string, number>> = {};

  @Property({ type: Date, defaultRaw: "now()" })
  created_at: Opt<Date> = new Date();

  @Property({ type: Date, defaultRaw: "now()" })
  updated_at: Opt<Date> = new Date();
}
