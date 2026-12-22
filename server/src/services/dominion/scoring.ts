import { dominionEndsAt, FINALE_HOURS, HOUR } from "./rules.js";

export interface DominionScoreSample {
  readonly at: number;
  /** Existing Empire Points for this event yard and the event outposts it holds at this time. */
  readonly empirePoints: number;
}

export interface DominionFinaleEntrant {
  /** Server-issued alias for this event world. */
  readonly alias: string;
  readonly samples: readonly DominionScoreSample[];
}

export interface DominionFinaleRow {
  readonly alias: string;
  readonly you: boolean;
  readonly rank: number;
  readonly averageEmpirePoints: number;
}

export interface DominionFinaleBoard {
  readonly readings: number;
  readonly rows: readonly DominionFinaleRow[];
}

/** Record a score at the close of each of the final 72 hours, including the frozen score at the end. */
export const dominionSampleTimes = (startsAt: number): readonly number[] => {
  const endsAt = dominionEndsAt(startsAt);
  const first = endsAt - (FINALE_HOURS - 1) * HOUR;
  return Array.from({ length: FINALE_HOURS }, (_, index) => first + index * HOUR);
};

/**
 * The preauthorised viewer's world only. The same elapsed hours must be present for each
 * participant. Returns null for an incomplete or invalid set of readings, so the caller can
 * wait for the snapshot to commit before displaying the board. Real identities are joined
 * separately after play ends.
 */
export const rankDominionFinale = (
  startsAt: number,
  now: number,
  entrants: readonly DominionFinaleEntrant[],
  viewerAlias: string,
): DominionFinaleBoard | null => {
  const times = new Set(dominionSampleTimes(startsAt).filter((at) => at <= now));
  const readings = times.size;
  if (readings === 0) return { readings, rows: [] };

  const aliases = new Set<string>();
  const totals: { alias: string; total: bigint }[] = [];
  for (const { alias, samples } of entrants) {
    if (aliases.has(alias) || samples.length !== readings) return null;
    aliases.add(alias);

    let total = 0n;
    const seen = new Set<number>();
    for (const { at, empirePoints } of samples) {
      if (!times.has(at) || seen.has(at) || !Number.isSafeInteger(empirePoints) || empirePoints < 0) return null;
      seen.add(at);
      total += BigInt(empirePoints);
    }
    totals.push({ alias, total });
  }
  if (!aliases.has(viewerAlias)) return null;

  totals.sort((a, b) => {
    if (a.total !== b.total) return a.total > b.total ? -1 : 1;
    return a.alias < b.alias ? -1 : 1;
  });

  const count = BigInt(readings);
  let rank = 0;
  const rows = totals.map(({ alias, total }, index): DominionFinaleRow => {
    if (index === 0 || totals[index - 1]!.total !== total) rank = index + 1;
    return {
      alias,
      you: alias === viewerAlias,
      rank,
      averageEmpirePoints: Number(total / count) + Number(total % count) / readings,
    };
  });
  return { readings, rows };
};
