/**
 * Whether the device asks for less motion (`prefers-reduced-motion: reduce`).
 *
 * The yard, the map snow and the storm ask this every frame, and a
 * `matchMedia` call is not free on a phone (about 4 ms a second on a 6x
 * slowed one, PR #830). So the media query is made once and its answer kept,
 * and a change listener updates it when the player flips the setting.
 *
 * If `matchMedia` itself is swapped (tests stub it) the query is made again.
 * A stand-in without change events (a test stub) is asked on every call, as
 * before, so a stub that changes its answer is still followed.
 */

const QUERY = "(prefers-reduced-motion: reduce)";

let madeWith: typeof matchMedia | null = null;
let list: MediaQueryList | null = null;
let kept = false;
let listening = false;

const listen = (query: MediaQueryList): boolean => {
  const update = (event: MediaQueryListEvent): void => {
    if (list === query) kept = event.matches;
  };
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", update);
    return true;
  }
  // Safari before 14 has only the old listener API.
  if (typeof query.addListener === "function") {
    query.addListener(update);
    return true;
  }
  return false;
};

export const prefersReducedMotion = (): boolean => {
  if (typeof matchMedia !== "function") return false;
  if (matchMedia !== madeWith) {
    madeWith = matchMedia;
    list = matchMedia(QUERY);
    kept = Boolean(list?.matches);
    listening = list !== null && listen(list);
  }
  if (listening) return kept;
  return Boolean(matchMedia(QUERY)?.matches);
};
