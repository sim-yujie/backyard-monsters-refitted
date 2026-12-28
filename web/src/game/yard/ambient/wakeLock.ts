/**
 * Keeps the screen awake while Daydream is open or a battle runs (Screen Wake
 * Lock API): asked for on open, asked for again whenever the page is shown
 * again (the browser lets go of it when the tab is hidden) and, while it is
 * not held, at each touch, and failing silently where
 * the browser has none (older Safari, Firefox before 126) or says no (low
 * battery, no user gesture yet). Returns the release.
 */

interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
}

interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

export const keepScreenAwake = (
  wakeLock: WakeLockLike | undefined = (globalThis.navigator as { wakeLock?: WakeLockLike } | undefined)?.wakeLock,
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> | undefined = globalThis.document,
): (() => void) => {
  if (!wakeLock || !doc) return () => {};
  let sentinel: WakeLockSentinelLike | null = null;
  let stopped = false;
  let asking = false;
  const ask = (): void => {
    if (stopped || asking || doc.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
    asking = true;
    wakeLock.request("screen").then(
      (got) => {
        asking = false;
        if (stopped) void got.release().catch(() => {});
        else sentinel = got;
      },
      () => {
        asking = false;
      },
    );
  };
  doc.addEventListener("visibilitychange", ask);
  // Capture: the canvas may keep its touches to itself.
  doc.addEventListener("pointerdown", ask, true);
  ask();
  return () => {
    stopped = true;
    doc.removeEventListener("visibilitychange", ask);
    doc.removeEventListener("pointerdown", ask, true);
    void sentinel?.release().catch(() => {});
    sentinel = null;
  };
};
