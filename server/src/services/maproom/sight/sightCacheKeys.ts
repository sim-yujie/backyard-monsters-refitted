/** Shared by the server and offline account tools (no server imports). */
export const allianceSightKey = (id: number): string => `sight:ally:${id}`;
/**
 * The alliance's sight generation (server lag fix, 15 Dec 2026): the server keeps each alliance's
 * sight in memory and rebuilds it from Postgres when this key is gone or changed, so an offline
 * tool (`releaseOutposts.ts`, `deleteAccount.ts`) that changed a member's bases drops it here.
 */
export const allianceSightGenerationKey = (id: number): string => `${allianceSightKey(id)}:gen`;
/** The old Redis union cache's helper keys (before patch 11.8): still dropped, in case one outlived its server. */
export const allianceSightBuildKey = (id: number): string => `${allianceSightKey(id)}:build`;
export const allianceSightLockKey = (id: number): string => `${allianceSightKey(id)}:lock`;
export const allianceSightOldKey = (id: number): string => `${allianceSightKey(id)}:old`;
/** Every key that, deleted, makes the server read the alliance's sight from Postgres again. */
export const allianceSightInvalidationKeys = (id: number): string[] => [
  allianceSightGenerationKey(id), allianceSightKey(id), allianceSightOldKey(id), allianceSightBuildKey(id),
];
