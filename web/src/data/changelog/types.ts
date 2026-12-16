/**
 * One release's "What's new" cards (`ui/events/WhatsNewDialog.ts`). Each
 * release is one file in this folder; `index.ts` lists them newest first.
 */

export interface ChangelogCard {
  /** A picture under web/public through `artUrl()`, e.g. `artUrl("/whats-new/beta4-events.webp")` (16:9 reads best). */
  readonly image: string;
  readonly title: string;
  /** One or two short sentences, in everyday words. */
  readonly text: string;
}

export interface ChangelogRelease {
  /** The release name the server records as seen, e.g. `2.0.0-beta.4`. */
  readonly version: string;
  /** What the dialog's heading says, e.g. "Beta 4". */
  readonly title: string;
  readonly cards: readonly ChangelogCard[];
  /**
   * A page with the full notes (the release's Patreon post), shown as a
   * button under the cards and opened in a new tab. Give both or neither.
   */
  readonly moreUrl?: string;
  /** The button's words, e.g. "Full details on Patreon". */
  readonly moreLabel?: string;
}
