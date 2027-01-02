import type { Context } from "koa";

/**
 * The no-press log (patch 11.8; owner's desk card bot-opinions2, "log
 * first", 15 Dec 2026): one player's Repeat attacks arrived almost all with
 * no mouse or touch press (`pi=n`), unlike every other player's. Before
 * deciding, the owner wanted a day of facts on what those actions are and
 * how the camps behind them were opened. Two log lines, nothing else: no
 * table, no Redis, no request of its own, nothing a player sees, and no rule
 * reads them.
 *
 * - {@link NO_PRESS_LOG}: a write with the game's `n` note (no fresh press),
 *   or with no note at all (`none`: not sent by the game's page, so no trail
 *   either), that is a real action (`user/realActions.ts`) or one of
 *   {@link NO_PRESS_LOOK_ROUTES} (opening a camp's card asks for its Repeat
 *   plan). Properties: `userid`, `route`, `note`, `ok`, then the trail below.
 * - {@link REPEAT_START_LOG}: every Repeat attack, pressed or not.
 *   Properties: `userid`, `startedAt` (server time the request arrived),
 *   `tookMs`, `ok`, `status`, `note` (`pi`), `baseid`, then the trail.
 *
 * The trail rides on the request as a few query parameters the game adds to
 * a write with no fresh press and to every Repeat attack
 * (`web/src/api/pointerSignal.ts` TRAIL_PARAMS), each null when absent:
 * `pressAgeMs` (since the last press by the event's clock), `pressHeardMs`
 * (by the page's clock when it heard the press: a gap between the two would
 * be a skewed event clock), `pressKind` (m1, m0, t, or s for a press the page
 * made up), `keyAgeMs` (since the last key press; which key is never sent),
 * `openSource`, `openVia` and `openAgeMs` (how the Map Room's last card was
 * opened, the key or press just before it, and how long ago).
 *
 * In production the lines go to `server/logs/bymr-YYYY-MM-DD.jsonl` (and its
 * rotated `.1`-`.9`). One player's no-press lines by action and open source:
 *
 *     grep -h '"no-press"' logs/bymr-*.jsonl* | jq -r 'select(.message == "no-press" and .properties.userid == 1426) | .properties | "\(.route)\t\(.openSource // "-")/\(.openVia // "-")"' | sort | uniq -c | sort -rn
 *
 * A camp card's Repeat plan is also asked again by itself after a Repeat
 * ends: that line keeps the earlier open, with a larger `openAgeMs`. Since the
 * map answers most camp cards itself (`GET /worldmapv2/repeatplans`), a card
 * asks only when monsters would have to move in; a Repeat's own line still
 * carries how its card was opened.
 */

export const NO_PRESS_LOG = "no-press";
export const REPEAT_START_LOG = "repeat-start";

/** The Repeat attack's route, as `app.routes.ts` registers it. */
export const REPEAT_ROUTE = "/worldmapv2/autoattack";

/**
 * Writes that are not real actions but are logged when unpressed: a camp's
 * card asks for its Repeat plan when it opens, and Attack on a camp out of
 * range asks for a Smart move.
 */
export const NO_PRESS_LOOK_ROUTES: ReadonlySet<string> = new Set(["/worldmapv2/autoattackplan", "/worldmapv2/smartmove"]);

/** The trail's query parameters (`web/src/api/pointerSignal.ts` TRAIL_PARAMS). */
export const TRAIL_PARAMS = {
  pressAge: "pa",
  pressHeard: "ph",
  pressKind: "pk",
  keyAge: "ka",
  openSource: "os",
  openVia: "ov",
  openAge: "oa",
} as const;

const PRESS_KINDS: ReadonlySet<string> = new Set(["m1", "m0", "t", "s"]);
const OPEN_SOURCES: ReadonlySet<string> = new Set(["click", "minimap", "bookmark", "outpost", "coords", "home", "mail", "back", "test"]);
const OPEN_VIAS: ReadonlySet<string> = new Set(["k", "p", "-"]);

export interface Trail {
  readonly pressAgeMs: number | null;
  readonly pressHeardMs: number | null;
  readonly pressKind: string | null;
  readonly keyAgeMs: number | null;
  readonly openSource: string | null;
  readonly openVia: string | null;
  readonly openAgeMs: number | null;
}

/** A whole number of ms, negative kept (a skewed clock is the point); anything else null. */
const msOf = (raw: unknown): number | null => (typeof raw === "string" && /^-?\d{1,12}$/.test(raw) ? Number(raw) : null);

const oneOf = (raw: unknown, allowed: ReadonlySet<string>): string | null =>
  typeof raw === "string" && allowed.has(raw) ? raw : raw === undefined ? null : "other";

/** The trail from a request's query; what is missing or malformed is null ("other" for an unknown word). */
export const trailOf = (query: Record<string, unknown>): Trail => ({
  pressAgeMs: msOf(query[TRAIL_PARAMS.pressAge]),
  pressHeardMs: msOf(query[TRAIL_PARAMS.pressHeard]),
  pressKind: oneOf(query[TRAIL_PARAMS.pressKind], PRESS_KINDS),
  keyAgeMs: msOf(query[TRAIL_PARAMS.keyAge]),
  openSource: oneOf(query[TRAIL_PARAMS.openSource], OPEN_SOURCES),
  openVia: oneOf(query[TRAIL_PARAMS.openVia], OPEN_VIAS),
  openAgeMs: msOf(query[TRAIL_PARAMS.openAge]),
});

export type LogLine = (message: string, properties: Record<string, unknown>) => void;

/**
 * Called by player watch's middleware (`middleware/playerWatch.ts`) for each
 * signed-in write once answered: at most two log lines, and for any other
 * write a string compare or two.
 */
export const logNoPress = (
  log: LogLine,
  ctx: Context,
  input: {
    readonly userid: number;
    readonly route: string;
    /** The write's note: m1, m0, t, n, or none. */
    readonly note: string;
    readonly realAction: boolean;
    readonly ok: boolean;
    readonly arrivedMs: number;
    readonly nowMs: number;
  },
): void => {
  const { userid, route, note, realAction, ok, arrivedMs, nowMs } = input;
  const repeat = route === REPEAT_ROUTE;
  const unpressed = (note === "n" || note === "none") && (realAction || NO_PRESS_LOOK_ROUTES.has(route));
  if (!repeat && !unpressed) return;
  const trail = trailOf(ctx.query as Record<string, unknown>);
  if (repeat) {
    const baseid = (ctx.request as { body?: { baseid?: unknown } }).body?.baseid;
    log(REPEAT_START_LOG, {
      userid,
      startedAt: new Date(arrivedMs).toISOString(),
      tookMs: nowMs - arrivedMs,
      ok,
      status: ctx.status,
      note,
      baseid: typeof baseid === "string" || typeof baseid === "number" ? String(baseid) : null,
      ...trail,
    });
  }
  if (unpressed) log(NO_PRESS_LOG, { userid, route, note, ok, ...trail });
};
