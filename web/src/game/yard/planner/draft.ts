import { LAYOUT_VERSION, type Layout } from "@/api/types";
import type { Plan } from "./plan";

/**
 * The planner's automatic draft (owner, desk plannersave1, 20 Dec 2026).
 *
 * A player lost two hours of planning to a disconnect: a plan lived only in
 * the open page until it was saved to a slot or applied. Now every change is
 * kept on this device (localStorage) about two seconds after the player stops,
 * and again when the page is hidden or closed, one draft per player and yard.
 * Opening the planner on that yard again offers it back.
 *
 * No server, no save slot: it works while disconnected and does not follow
 * the player to another device. A draft older than seven days is dropped.
 * Storage that is full, or refused (private mode), fails quietly: the planner
 * works as it always did.
 *
 * The draft holds what the plan holds that a restore needs: every building on
 * the plot by id with its spot, and the ids in the drawer. Unlike a slot save
 * it keeps decorations put down out of storage, by their storage ids, so a
 * restore puts back exactly what was there.
 */

export const DRAFT_PREFIX = "bymr.plannerDraft.";
/** Kept this long, then dropped (owner). */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Kept this long after the last change (owner: "about 2 s"). */
export const DRAFT_DELAY_MS = 2000;
const DRAFT_VERSION = 1;

export interface PlannerDraft {
  readonly v: typeof DRAFT_VERSION;
  /** When it was kept, epoch milliseconds. */
  readonly at: number;
  /** The plot the plan was made on. */
  readonly expansion: number;
  /** The slot the plan was loaded from or saved to, so Save goes back to it. */
  readonly slot: number | null;
  readonly slotName: string;
  /** On the plot: [id, type, x, y]. */
  readonly nodes: readonly (readonly [number, number, number, number])[];
  /** In the drawer: [id, type]. */
  readonly stored: readonly (readonly [number, number])[];
}

/**
 * The draft's key: per player, so two accounts on one browser never see each
 * other's, and per yard (the main yard, each outpost, the Inferno).
 */
export const draftKey = (userId: number, yardId: string): string => `${DRAFT_PREFIX}${userId}.${yardId}`;

/** The yard part of the key: "main", or the kind and baseid of an outpost or the Inferno. */
export const draftYardId = (kind: string, baseid: string | undefined): string =>
  kind === "main" || baseid === undefined ? kind : `${kind}-${baseid}`;

/** The plan as a draft: what is on the plot and what is in the drawer. */
export const draftOf = (plan: Plan, slot: number | null, slotName: string, at: number): PlannerDraft => ({
  v: DRAFT_VERSION,
  at,
  expansion: plan.expansion,
  slot,
  slotName,
  nodes: plan
    .buildings()
    .map((node) => [node.id, node.type, node.x, node.y] as const)
    .sort((a, b) => a[0] - b[0]),
  stored: plan
    .storedNodes()
    .filter((node) => !node.fixed)
    .map((node) => [node.id, node.type] as const),
});

/**
 * Where everything stands, and nothing else: two drafts with the same key put
 * every building in the same place. The time, the slot and the levels (a
 * wall upgrade in the planner) are left out.
 */
export const positionsKey = (draft: Pick<PlannerDraft, "nodes" | "stored">): string =>
  `${[...draft.nodes]
    .sort((a, b) => a[0] - b[0])
    .map(([id, , x, y]) => `${id}:${x},${y}`)
    .join(";")}|${[...draft.stored]
    .map(([id]) => id)
    .sort((a, b) => a - b)
    .join(",")}`;

/** The draft as a layout, for the planner's load path (`planLoad`). */
export const draftAsLayout = (draft: PlannerDraft, name: string): Layout => ({
  slot: draft.slot ?? -1,
  name,
  version: LAYOUT_VERSION,
  expansion: draft.expansion,
  updatedAt: draft.at,
  nodes: draft.nodes.map(([id, t, x, y]) => ({ id, t, x, y })),
  stored: draft.stored.map(([id, t]) => ({ id, t })),
});

const isInt = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A stored text read back as a draft, or null when it is not one. */
export const parseDraft = (text: string | null): PlannerDraft | null => {
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const draft = raw as Record<string, unknown>;
  if (draft["v"] !== DRAFT_VERSION || !isInt(draft["at"]) || !isInt(draft["expansion"])) return null;
  const slot = draft["slot"];
  if (slot !== null && !isInt(slot)) return null;
  if (typeof draft["slotName"] !== "string") return null;
  const nodes = draft["nodes"];
  const stored = draft["stored"];
  if (!Array.isArray(nodes) || !Array.isArray(stored)) return null;
  if (!nodes.every((node) => Array.isArray(node) && node.length === 4 && node.every(isInt))) return null;
  if (!stored.every((node) => Array.isArray(node) && node.length === 2 && node.every(isInt))) return null;
  return raw as PlannerDraft;
};

const expired = (draft: PlannerDraft, now: number): boolean => now - draft.at > DRAFT_MAX_AGE_MS;

/** This browser's localStorage, or null where reading it throws (some private modes). */
export const browserStorage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The draft under `key`, or null. One past seven days, or unreadable, is removed. */
export const readDraft = (storage: Storage | null, key: string, now: number): PlannerDraft | null => {
  if (!storage) return null;
  try {
    const text = storage.getItem(key);
    if (text === null) return null;
    const draft = parseDraft(text);
    if (draft && !expired(draft, now)) return draft;
    storage.removeItem(key);
  } catch {
    // Refused storage: as if there were no draft.
  }
  return null;
};

/** Keeps `draft` under `key`; false when storage is full or refused. */
export const writeDraft = (storage: Storage | null, key: string, draft: PlannerDraft): boolean => {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
};

export const removeDraft = (storage: Storage | null, key: string): void => {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing to do: refused storage holds no draft we could reach.
  }
};

/** Drops every draft on this browser past seven days old, any player's, any yard's. */
export const sweepDrafts = (storage: Storage | null, now: number): void => {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const draft = parseDraft(storage.getItem(key));
      if (!draft || expired(draft, now)) storage.removeItem(key);
    }
  } catch {
    // Refused storage: nothing to sweep.
  }
};

/**
 * When a draft was kept, in the player's local time: "14:32" today, with the
 * date before it on any other day ("19 Dec at 14:32"), and the year when it
 * is not this year's.
 */
export const draftTime = (at: number, now: number, locale?: string): string => {
  const then = new Date(at);
  const today = new Date(now);
  // Kept on one line: "4:45 PM" never breaks before its "PM" on a phone.
  const time = then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00a0");
  if (then.toDateString() === today.toDateString()) return time;
  const date = then.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(then.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
  return `${date} at ${time}`;
};

/** What the keeper writes when it fires: a draft, "clear" (nothing unsaved) or "skip" (keep what is there). */
export type DraftSnapshot = PlannerDraft | "clear" | "skip";

export interface DraftKeeperOptions {
  readonly key: string;
  readonly storage?: () => Storage | null;
  /** The plan as it stands now. */
  readonly snapshot: () => DraftSnapshot;
  readonly delayMs?: number;
}

/**
 * Keeps the draft about two seconds after the last change (debounced), or
 * at once on `flush` (the page is hidden or closed, the planner closes).
 *
 * Paused while the player has not yet answered "Restore it?", so the draft
 * waiting for them is never written over by the plan they opened on. Stopped
 * after an Apply or an explicit discard: nothing more is written.
 */
export class DraftKeeper {
  private readonly key: string;
  private readonly storage: () => Storage | null;
  private readonly snapshot: () => DraftSnapshot;
  private readonly delayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** What storage holds as far as this keeper knows: a positions key, null for nothing, undefined unknown. */
  private written: string | null | undefined = undefined;
  private paused = false;
  private stopped = false;

  constructor(options: DraftKeeperOptions) {
    this.key = options.key;
    this.storage = options.storage ?? browserStorage;
    this.snapshot = options.snapshot;
    this.delayMs = options.delayMs ?? DRAFT_DELAY_MS;
  }

  /** The plan changed: keep it once the player has been still for the delay. */
  changed(): void {
    if (this.stopped) return;
    this.cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delayMs);
  }

  /** Keeps the plan now. */
  flush(): void {
    this.cancelTimer();
    if (this.stopped || this.paused) return;
    const snapshot = this.snapshot();
    if (snapshot === "skip") return;
    if (snapshot === "clear") {
      this.clear();
      return;
    }
    const positions = `${snapshot.slot ?? ""}#${positionsKey(snapshot)}`;
    if (positions === this.written) return;
    if (writeDraft(this.storage(), this.key, snapshot)) this.written = positions;
  }

  /** Nothing is unsaved (a slot save, an undo back to the start): drops the draft. */
  clear(): void {
    if (this.stopped || this.paused) return;
    this.cancelTimer();
    if (this.written === null) return;
    removeDraft(this.storage(), this.key);
    this.written = null;
  }

  /** Drops the draft even while paused: Discard, an Apply, leaving with "discard". */
  discard(): void {
    this.cancelTimer();
    removeDraft(this.storage(), this.key);
    this.written = null;
  }

  pause(): void {
    this.cancelTimer();
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Writes nothing more. */
  stop(): void {
    this.cancelTimer();
    this.stopped = true;
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
