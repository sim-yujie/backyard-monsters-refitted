import { BETA_4 } from "./beta4";
import { BETA_5 } from "./beta5";
import { BETA_6 } from "./beta6";
import { BETA_7 } from "./beta7";
import { BETA_8 } from "./beta8";
import { BETA_9 } from "./beta9";
import { BETA_10 } from "./beta10";
import { BETA_11 } from "./beta11";
import { BETA_12 } from "./beta12";
import { BETA_13 } from "./beta13";
import { BETA_14 } from "./beta14";
import type { ChangelogRelease } from "./types";

export type { ChangelogCard, ChangelogRelease } from "./types";

/**
 * Every release's "What's new" cards, NEWEST FIRST. To add a release: make a
 * file beside this one (copy `beta4.ts`), put its pictures in
 * web/public/whats-new/, and add it at the top of this list. The first entry
 * is the one that pops up once for every player after the update.
 */
export const CHANGELOG: readonly ChangelogRelease[] = [BETA_14, BETA_13, BETA_12, BETA_11, BETA_10, BETA_9, BETA_8, BETA_7, BETA_6, BETA_5, BETA_4];

/** The newest release, the one that pops up. */
export const LATEST_RELEASE: ChangelogRelease | undefined = CHANGELOG[0];
