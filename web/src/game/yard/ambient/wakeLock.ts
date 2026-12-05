/**
 * Keeps the screen awake while Yard view is open (Screen Wake Lock API):
 * asked for on open, asked for again whenever the page is shown again (the
 * browser lets go of it when the tab is hidden), and failing silently where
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
  const ask = (): void => {
    if (stopped || doc.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
    wakeLock.request("screen").then(
      (got) => {
        if (stopped) void got.release().catch(() => {});
        else sentinel = got;
      },
      () => {},
    );
  };
  const onVisibility = (): void => ask();
  doc.addEventListener("visibilitychange", onVisibility);
  ask();
  return () => {
    stopped = true;
    doc.removeEventListener("visibilitychange", onVisibility);
    void sentinel?.release().catch(() => {});
    sentinel = null;
  };
};
