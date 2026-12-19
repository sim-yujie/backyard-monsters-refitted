import type { FlagEntry, FlagKind } from "./flaggedPlayers.js";

/**
 * Game bugs that made the cheat checks flag honest players, since fixed
 * (owner, desk card flag-tidy1, 18 Dec 2026: "tuck away entries from known
 * game bugs that are since fixed"). The Flagged list tucks away an entry
 * that matches one of these, by its check AND its time, and labels it with
 * the bug ("Known bug: Descent loot, fixed in 9"); it never counts in the
 * Flagged tab's badge or Home's weekly line. Nothing is deleted: the entry
 * stays one click away under the player's tucked-away entries.
 *
 * To add a bug: one more row below. Match it as narrowly as the bug was
 * (the yard kind and the field the bug got wrong), so that a real cheat try
 * in the same days, on another yard or another field, still shows. Times are
 * UTC; `from` is inclusive, `until` exclusive. A release's time is when its
 * git tag was made (`20270106_CreateServerStart.ts` seeds the same times),
 * a few minutes before it went live.
 */
export interface KnownFlagBug {
  /** Stable id, sent to the dashboard. */
  id: string;
  /** What the admin reads after "Known bug: ". */
  label: string;
  /** The release that fixed it, as the owner names releases ("11.9"). */
  fixedIn: string;
  /** One sentence on what went wrong, for the label's tooltip. */
  why: string;
  /** The entry's check: a fight save that disagreed with the replay, an economy save... */
  kind: FlagKind;
  /** The yard kind the bug was on (the entry's yard tag: "descent", "mr1-tribe", "wasteland"); null for any yard. */
  yard: string | null;
  /** A field the entry must name (the one the bug got wrong); null for any. */
  field: string | null;
  /** First moment the bug could flag anyone (UTC, inclusive). */
  from: string;
  /** When the fix went live (UTC, exclusive). */
  until: string;
}

export const KNOWN_FLAG_BUGS: readonly KnownFlagBug[] = [
  {
    // Release 7.9 changed the battle rules (a wall blocks paths where it is
    // drawn; 7.10 then melee reach) without a rules stamp, so pages opened
    // before it kept fighting the walled Map Room 1 tribes by the old rules
    // and every save there was refused and flagged. The live entries: none on
    // a Map Room 1 tribe before 7.9, 126 from 18 Nov 13:16 to 19 Nov 23:48
    // (well past the 3 hours after the release), then the usual one every day
    // or two from 21 Nov. 8.4 refuses such pages at the attack start and
    // never flags their saves (`2dd5dc5ab`, rules stamp).
    id: "mr1-tribe-7.9",
    label: "Map Room 1 tribe after 7.9",
    fixedIn: "8.4",
    why: "Pages opened before release 7.9 fought Map Room 1 tribes by the old battle rules, so the server's replay disagreed. Since 8.4 such pages are refused at the start and never flagged",
    kind: "fight",
    yard: "mr1-tribe",
    field: null,
    from: "2026-11-18T13:10:57Z", // v2.0.0-beta.7.9
    until: "2026-11-20T04:21:09Z", // v2.0.0-beta.8, the first release after the burst ended
  },
  {
    // The Descent start answered no clock, so the page fought Krallen without
    // her Krallen Hunt loot aura while the server's replay gave it: the loot
    // disagreed (`7a95cca15`, "66 Descent saves since 16 Nov"). The aura came
    // in 7.4; the live entries naming Loot on a Descent yard run 16 Nov 11:09
    // to 26 Nov 13:40 and stop with beta 9 (the one Descent entry after it,
    // 28 Nov, is building health only and still shows).
    id: "descent-loot",
    label: "Descent loot",
    fixedIn: "9",
    why: "The page fought Krallen in the Descent without her Krallen Hunt loot aura, while the server's replay gave it, so the loot disagreed. Fixed in beta 9",
    kind: "fight",
    yard: "descent",
    field: "attackloot",
    from: "2026-11-13T15:32:41Z", // v2.0.0-beta.7.4, Krallen's loot aura
    until: "2026-11-26T23:47:56Z", // v2.0.0-beta.9
  },
  {
    // The Wasteland attack load dropped the Flinger room the server served,
    // so the page filled the Flinger to 2,250 whatever its level and the
    // server refused the fuller fling (`28b2df1cb`; jhin, Xahryx, Morph,
    // 16 Dec). Wasteland attacks came in beta 11.
    id: "wasteland-fling",
    label: "Flinger room in the Wasteland",
    fixedIn: "11.9",
    why: "Wasteland attacks filled the Flinger to 2,250 whatever its level, and the server refused the fuller fling. Fixed in 11.9",
    kind: "fight",
    yard: "wasteland",
    field: "flingOverRoom",
    from: "2026-12-12T04:32:14Z", // v2.0.0-beta.11, the Wasteland
    until: "2026-12-16T09:56:52Z", // v2.0.0-beta.11.9
  },
];

/** The table with its times read once. */
const WINDOWS = KNOWN_FLAG_BUGS.map((bug) => ({ bug, from: Date.parse(bug.from), until: Date.parse(bug.until) }));

/** The known bug an entry came from, or null: its check, yard and field match a row, inside its window. */
export const knownBugOf = (
  entry: Pick<FlagEntry, "time" | "kind" | "fields" | "yardKey">,
  bugs: readonly KnownFlagBug[] = KNOWN_FLAG_BUGS,
): KnownFlagBug | null => {
  const at = Date.parse(entry.time);
  if (!Number.isFinite(at)) return null;
  const windows = bugs === KNOWN_FLAG_BUGS ? WINDOWS : bugs.map((bug) => ({ bug, from: Date.parse(bug.from), until: Date.parse(bug.until) }));
  for (const { bug, from, until } of windows) {
    if (at < from || at >= until || entry.kind !== bug.kind) continue;
    if (bug.yard !== null && !entry.yardKey?.startsWith(`${bug.yard}:`)) continue;
    if (bug.field !== null && !entry.fields.includes(bug.field)) continue;
    return bug;
  }
  return null;
};
