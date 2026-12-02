/** Shared by the server and offline account tools (no server imports). */
export const allianceSightKey = (id: number): string => `sight:ally:${id}`;
export const allianceSightBuildKey = (id: number): string => `${allianceSightKey(id)}:build`;
export const allianceSightLockKey = (id: number): string => `${allianceSightKey(id)}:lock`;
export const allianceSightOldKey = (id: number): string => `${allianceSightKey(id)}:old`;
/** Keep the lock: invalidation cancels publication, not mutual exclusion. */
export const allianceSightInvalidationKeys = (id: number): string[] => [
  allianceSightKey(id), allianceSightOldKey(id), allianceSightBuildKey(id),
];
