import type { WatchHour, WatchPoint } from "./clockWatch.js";

/** The silent comparison's log lines, added up as text for `src/scripts/yard-clock-report.ts`. */

type Counts = Record<string, number>;

const add = (total: Counts, more: Readonly<Partial<Counts>> | undefined): void => {
  for (const [key, count] of Object.entries(more ?? {})) total[key] = (total[key] ?? 0) + (count ?? 0);
};

const listed = (counts: Counts): string =>
  Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, count]) => `${key} ${count}`)
    .join(", ") || "none";

/** A log line's properties, when it is one of the comparison's. */
const propertiesOf = (line: string): Record<string, unknown> | null => {
  if (!line.includes("yard-clock-")) return null;
  try {
    const { properties } = JSON.parse(line.slice(line.indexOf("{"))) as { properties?: Record<string, unknown> };
    return properties ?? null;
  } catch {
    return null;
  }
};

export const reportOf = (lines: readonly string[]): string => {
  const hours: WatchHour[] = [];
  const details: Record<string, unknown>[] = [];
  for (const line of lines) {
    const properties = propertiesOf(line);
    if (properties?.event === "yard-clock-compare") hours.push(properties as unknown as WatchHour);
    if (properties?.event === "yard-clock-unexplained") details.push(properties);
  }
  if (hours.length === 0) return "No comparison lines found. Is YARD_CLOCK_COMPARE=on, and has an hour passed?";

  const from = hours.map((hour) => hour.from).sort()[0]!;
  const to = hours.map((hour) => hour.to).sort().at(-1)!;
  const covered = hours.reduce((sum, hour) => sum + Date.parse(hour.to) - Date.parse(hour.from), 0);

  const points = new Map<string, { counts: Counts; causes: Counts }>();
  const trip: Counts = {};
  const tidied: Counts = {};
  const odd: Counts = {};
  const oddFound: Counts = {};
  const whole: Counts = {};
  let slowest = 0;
  for (const hour of hours) {
    for (const [point, { causes, ...counts }] of Object.entries(hour.points)) {
      const total = points.get(point) ?? { counts: {}, causes: {} };
      points.set(point, total);
      add(total.counts, counts);
      add(total.causes, causes);
    }
    const { tidied: more, ...rows } = hour.roundTrip;
    add(trip, rows);
    add(tidied, more);
    add(odd, { rows: hour.odd.rows, oddRows: hour.odd.oddRows });
    add(oddFound, hour.odd.found);
    add(whole, { ms: hour.ms, skipped: hour.skipped, failed: hour.failed });
    slowest = Math.max(slowest, hour.slowestMs);
  }

  const unexplained = [...points.values()].reduce((sum, { counts }) => sum + (counts.unexplained ?? 0), 0) + (trip.unexplained ?? 0);
  const compared = [...points.values()].reduce((sum, { counts }) => sum + (counts.compared ?? 0), 0);
  const order: WatchPoint[] = ["catchUp", "attackStart", "landing", "visit", "map", "army"];
  const out = [
    `Yard clock comparison, ${from} to ${to}: ${(covered / 3_600_000).toFixed(1)} hours covered`,
    compared === 0
      ? "NOTHING COMPARED yet."
      : unexplained === 0 && !whole.failed
        ? `CLEAN: no unexplained difference in ${compared} comparisons.`
        : `NOT CLEAN: ${unexplained} yards with an unexplained difference, ${whole.failed ?? 0} comparisons failed.`,
    "",
    "Point          compared      equal  unexplained   ms each  buildings that differ, by cause (section 8)",
    ...order
      .filter((point) => points.has(point))
      .map((point) => {
        const { counts, causes } = points.get(point)!;
        const { compared = 0, equal = 0, unexplained: bad = 0, ms = 0 } = counts;
        const each = compared > 0 ? (ms / compared).toFixed(3) : "-";
        return `${point.padEnd(12)}${String(compared).padStart(11)}${String(equal).padStart(11)}${String(bad).padStart(13)}${each.padStart(10)}  ${listed(causes)}`;
      }),
    "",
    `Row to clock and back: ${trip.rows ?? 0} rows, ${trip.same ?? 0} the very same, ${trip.unexplained ?? 0} unexplained. Buildings tidied: ${listed(tidied)}`,
    `Odd rows: ${odd.oddRows ?? 0} of ${odd.rows ?? 0} looked at. Found: ${listed(oddFound)}`,
    `Cost: ${((whole.ms ?? 0) / 1000).toFixed(1)} s in all (${((100 * (whole.ms ?? 0)) / Math.max(1, covered)).toFixed(3)}% of one processor), slowest ${slowest} ms, ${whole.skipped ?? 0} skipped over the budget`,
  ];
  const failure = hours.find((hour) => hour.firstFailure)?.firstFailure;
  if (failure) out.push(`First failure: ${failure}`);
  if (details.length > 0) {
    out.push("", `Unexplained, ${details.length} logged (at most 20 an hour), first 40:`);
    for (const one of details.slice(0, 40)) {
      out.push(
        `  ${one.point} yard ${one.basesaveid} building ${one.id} (type ${one.t}) ${one.field}: clock ${JSON.stringify(one.clock)}, today ${JSON.stringify(one.today)}; savetime ${one.savetime}, at ${one.at}`
      );
    }
  }
  return out.join("\n");
};
