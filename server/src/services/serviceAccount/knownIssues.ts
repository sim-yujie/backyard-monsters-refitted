/**
 * Problems the team already knows about, in our own words, for the 3-hourly
 * bug report check. The "known" reply can be chosen only for one of these,
 * so an empty list means it is never sent. Add a line when a bug is
 * confirmed and take it out when its fix is live. The repository is public:
 * nothing about players or how to abuse a bug.
 */
export interface KnownIssue {
  /** Short and stable: letters, digits and dashes. */
  readonly id: string;
  readonly description: string;
}

export const KNOWN_ISSUES: readonly KnownIssue[] = [];
