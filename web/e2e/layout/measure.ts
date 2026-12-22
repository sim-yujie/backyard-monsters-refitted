/**
 * What the layout check measures on one open window, in the page.
 *
 * `checkWindow` runs inside the browser (it is passed to `page.evaluate`, so
 * it must not use anything from outside its own body) and returns every rule
 * the window breaks, in plain words. The rules (owner, 15 Nov 2026,
 * .claude/skills/layout-rules/SKILL.md):
 *
 * - the window box is inside the screen;
 * - on the centred (non-phone) layout it is no taller than the screen below
 *   the top bar;
 * - its close button, title and tabs are on the screen and nothing covers
 *   the close button (tabs further down a list that scrolls, such as the
 *   Champion's Mode tabs, are out of sight until it scrolls: not judged);
 * - its title's words are whole on its sign, never cut with "…";
 * - its list (the biggest box that scrolls, else the body) shows at least a
 *   few rows (`minList` px), or all of its content when that is shorter; a
 *   window that already fills the screen below the top bar cannot give its
 *   list more on a short screen (500px or less), and needs only
 *   `minListFull` px (two rows);
 * - something is actually drawn in the visible part of the list, and when the
 *   window names its items (`itemSelector`) one of them is in view.
 *
 * "Visible" means the part of a box left after cutting it to the screen and
 * to every parent that clips (overflow other than visible); a box that is
 * merely in the DOM, or scrolled out of its parent, does not count.
 */

export interface CheckArgs {
  /** The window's own class on its `.panel`, e.g. ".build-menu". */
  readonly panelSelector: string;
  /** Items that must be in view, e.g. ".build-tile". */
  readonly itemSelector: string | null;
  /** The fewest pixels of list a window may show (a few rows). */
  readonly minList: number;
  /** The fewest when the window already fills the screen below the top bar. */
  readonly minListFull: number;
  /** Rounding slack, in pixels. */
  readonly tolerance: number;
  /**
   * The window's way out, when it is not a `Close` button: Repeat attack's
   * sheet has Cancel; its working bar has none while the attack runs (null).
   */
  readonly closeSelector?: string | null;
  /**
   * Every tab in sight at once: a row that would slide sideways to show its
   * last tabs is a fault (the Monsters window on a 768 px iPad showed "La"
   * and no Champion; old-layout fix, beta 9).
   */
  readonly allTabs?: boolean;
  /**
   * Parts that must be wholly in sight without scrolling when the window
   * shows them (the Lab's Research buttons on a phone on its side were below
   * the fold; old-layout fix, beta 9).
   */
  readonly inSight?: string | null;
  /**
   * Buttons drawn over the screen (a dock, a strip), not a window: only
   * `inSight` is judged, and at least one part must show.
   */
  readonly hud?: boolean;
  /**
   * The window's own scroll box, when the biggest box that scrolls is not it:
   * Settings' Social tab has a country list (a box of its own, 240px, every
   * country in it) further down the tab, which the plain rule took for the
   * window's list and found out of sight.
   */
  readonly listSelector?: string | null;
  /**
   * The list's whole content can be reached: it fits in sight, or it scrolls.
   * A list its window cuts off that cannot scroll is a fault (the Notice
   * Board's Bugle opened big on a PC: its sheet grew to the whole story and
   * the frame cut it off; owner, 15 Dec 2026).
   */
  readonly listReachable?: boolean;
}

export interface CheckReport {
  readonly found: boolean;
  readonly phoneLayout: boolean;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly panel: {
    readonly top: number;
    readonly left: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly listHeight: number;
  readonly problems: readonly string[];
  readonly notes: readonly string[];
}

export const checkWindow = (args: CheckArgs): CheckReport => {
  interface Box {
    top: number;
    left: number;
    bottom: number;
    right: number;
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const tol = args.tolerance;
  const problems: string[] = [];
  const notes: string[] = [];
  const screen: Box = { top: 0, left: 0, bottom: vh, right: vw };
  const phoneLayout = window.matchMedia("(width <= 620px), (height <= 500px)").matches;

  const round = (value: number): number => Math.round(value);
  const height = (box: Box): number => Math.max(0, box.bottom - box.top);
  const width = (box: Box): number => Math.max(0, box.right - box.left);
  const intersect = (a: Box, b: Box): Box => ({
    top: Math.max(a.top, b.top),
    left: Math.max(a.left, b.left),
    bottom: Math.min(a.bottom, b.bottom),
    right: Math.min(a.right, b.right),
  });
  const boxOf = (element: Element): Box => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right };
  };
  const describe = (element: Element | null): string => {
    if (!element) return "nothing";
    const classes =
      typeof element.className === "string"
        ? element.className.trim().split(/\s+/).slice(0, 2)
        : [];
    return `${element.tagName.toLowerCase()}${classes.length ? `.${classes.join(".")}` : ""}`;
  };
  const shown = (element: Element): boolean => {
    for (let at: Element | null = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) < 0.05
      )
        return false;
      if (at instanceof HTMLElement && at.hidden) return false;
    }
    return true;
  };
  /** The part of an element left after the screen and every clipping parent cut it. */
  const visibleBox = (element: Element): Box => {
    let box = intersect(boxOf(element), screen);
    let fixed = getComputedStyle(element).position === "fixed";
    // The body's and the page's overflow belong to the screen, already cut above.
    for (
      let at = element.parentElement;
      at && at !== document.body && at !== document.documentElement;
      at = at.parentElement
    ) {
      const style = getComputedStyle(at);
      // A fixed box escapes its parents' clipping unless one of them makes a
      // containing block for it (a transform, filter or containment).
      const contains =
        style.transform !== "none" ||
        style.filter !== "none" ||
        /paint|strict|content/.test(style.contain);
      if (fixed && !contains) continue;
      if (contains) fixed = false;
      if (style.position === "fixed") fixed = true;
      if (style.overflowX !== "visible" || style.overflowY !== "visible")
        box = intersect(box, boxOf(at));
    }
    return box;
  };
  const hitInside = (box: Box, owner: Element): Element | null | true => {
    if (width(box) < 1 || height(box) < 1) return null;
    const hit = document.elementFromPoint(
      (box.left + box.right) / 2,
      (box.top + box.bottom) / 2,
    );
    if (!hit) return hit;
    if (owner.contains(hit)) return true;
    // A greyed button lets its tap fall through to the row or wrapper that
    // says why (ui/yard/whyBubble.ts whyWrap / whyArea): that is its own tap.
    if (owner.matches(":disabled") && hit.matches(".why-wrap, .why-area") && hit.contains(owner)) return true;
    return hit;
  };

  const panels = [...document.querySelectorAll(`.overlay__layer ${args.panelSelector}`)].filter(
    (element) => shown(element) && element.getBoundingClientRect().width > 0,
  );
  const panel = panels[panels.length - 1];
  if (!panel) {
    return {
      found: false,
      phoneLayout,
      viewport: { width: vw, height: vh },
      panel: null,
      listHeight: 0,
      problems: [`the window (${args.panelSelector}) is not on the screen`],
      notes,
    };
  }

  // The window box.
  const own = boxOf(panel);
  if (own.top < -tol || own.left < -tol || own.bottom > vh + tol || own.right > vw + tol) {
    problems.push(
      `window sticks out of the ${vw}x${vh} screen: top ${round(own.top)}, bottom ${round(own.bottom)}, ` +
        `left ${round(own.left)}, right ${round(own.right)}`,
    );
  }
  const hud = document.querySelector(".hud");
  const hudBottom = hud && shown(hud) ? Math.max(0, hud.getBoundingClientRect().bottom) : 0;
  if (!args.hud && !phoneLayout && height(own) > vh - hudBottom + tol) {
    problems.push(
      `window is ${round(height(own))} px tall, taller than the ${round(vh - hudBottom)} px below the top bar`,
    );
  }

  // Close button: on the screen and not covered.
  const closeSelector = args.closeSelector === undefined ? 'button[aria-label^="Close"]' : args.closeSelector;
  const close = closeSelector === null ? null : ([...panel.querySelectorAll(closeSelector)].find(shown) ?? null);
  if (closeSelector === null) {
    // A window with no way out while it works (Repeat attack's bar).
  } else if (!close) {
    problems.push("no close button is showing");
  } else {
    const box = visibleBox(close);
    const full = boxOf(close);
    if (height(box) < height(full) * 0.6 || width(box) < width(full) * 0.6) {
      problems.push(
        `close button is cut off (${round(width(box))}x${round(height(box))} px of it shows)`,
      );
    } else {
      const hit = hitInside(box, close);
      if (hit !== true) problems.push(`close button is covered by ${describe(hit)}`);
    }
  }

  // Title: on the screen when the window draws one.
  const title = panel.querySelector(".panel__title");
  if (title && shown(title) && height(boxOf(title)) > 1) {
    if (height(visibleBox(title)) < height(boxOf(title)) * 0.5)
      problems.push("title is cut off");
    // Its words whole on the sign (owner, 10 Dec 2026): never "Your worker
    // struck g…". A long title steps smaller, then onto two lines
    // (web/src/ui/titleFit.ts); words still wider (or, on two lines, taller)
    // than their box are cut.
    const words = title as HTMLElement;
    const wrapped = words.dataset["titleFit"] === "wrap";
    // Two lines at most: a third runs off the sign's painted band.
    const range = document.createRange();
    range.selectNodeContents(words);
    const pastTwoLines = range.getBoundingClientRect().height > parseFloat(getComputedStyle(words).fontSize) * 2.8;
    if (
      words.scrollWidth > words.clientWidth + tol ||
      (wrapped && (words.scrollHeight > words.clientHeight + tol || pastTwoLines))
    )
      problems.push(`title "${words.textContent ?? ""}" is cut on its sign`);
  } else {
    notes.push("no drawn .panel__title (painted or hidden title)");
  }

  // Tabs: in sight from top to bottom. A tab row that scrolls sideways may
  // hide a tab to the side; that one is skipped.
  const scrolls = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return style.overflowY === "auto" || style.overflowY === "scroll";
  };
  // A box whose content runs past it downwards: a list scrolled at the top.
  // (A tab row that scrolls sideways also computes overflow-y auto; it does
  // not count.)
  const inVerticalScroller = (element: Element): boolean => {
    for (let at = element.parentElement; at && at !== panel; at = at.parentElement)
      if (scrolls(at) && at.scrollHeight > at.clientHeight + tol) return true;
    return false;
  };
  const tabs = [...panel.querySelectorAll('[role="tab"], .tabs__tab')].filter(shown);
  let scrolledTabs = 0;
  for (const tab of tabs) {
    const box = visibleBox(tab);
    if (width(box) < 1) continue;
    if (args.allTabs && width(box) + tol < width(boxOf(tab))) {
      problems.push(
        `tab "${(tab.textContent ?? "").trim().slice(0, 24)}" is hidden to the side ` +
          `(${round(width(box))} of ${round(width(boxOf(tab)))} px show; the row slides)`,
      );
      continue;
    }
    if (height(box) < height(boxOf(tab)) * 0.5) {
      // Tabs further down a list (the Champion's Modes) are out of sight
      // until the list scrolls; only a tab cut off otherwise is a fault.
      if (inVerticalScroller(tab)) scrolledTabs += 1;
      else problems.push(`tab "${(tab.textContent ?? "").trim().slice(0, 24)}" is cut off`);
    }
  }

  if (scrolledTabs > 0) notes.push(`${scrolledTabs} tabs further down the list, not judged`);

  // Parts that must be in sight as the window opens, without scrolling.
  if (args.inSight) {
    const parts = [...panel.querySelectorAll(args.inSight)].filter(shown);
    if (args.hud && parts.length === 0) problems.push(`none of ${args.inSight} is showing`);
    for (const part of parts) {
      const full = boxOf(part);
      if (height(full) < 1 || width(full) < 1) continue;
      const box = visibleBox(part);
      const name = `${describe(part)} "${(part.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 24)}"`;
      if (height(box) + tol < height(full) || width(box) + tol < width(full)) {
        problems.push(
          `${name} is out of sight: ${round(height(box))} of ${round(height(full))} px show ` +
            `(top ${round(full.top)}, bottom ${round(full.bottom)} on a ${vh} px screen)`,
        );
      } else {
        const hit = hitInside(box, part);
        if (hit !== true) problems.push(`${name} is covered by ${describe(hit)}`);
      }
    }
  }

  // The list: the biggest box that scrolls, else the body.
  const body =
    panel.querySelector(":scope > .panel__body") ?? panel.querySelector(".panel__body");
  const scrollers = [...panel.querySelectorAll("*")].filter(
    (element) => scrolls(element) && shown(element),
  );
  const named = args.listSelector ? ([...panel.querySelectorAll(args.listSelector)].find(shown) ?? null) : null;
  const list =
    named ??
    scrollers.reduce<Element | null>(
      (best, element) =>
        best === null || element.scrollHeight > best.scrollHeight ? element : best,
      null,
    ) ?? body;
  // On a short screen (a phone on its side) a window that already runs from
  // just under the top bar to near the screen's foot cannot give its list
  // more: two rows are then enough (owner confirmed 15 Nov, desk card
  // layout-phone-list: Monsters' Train and Lab show 110px at 844x390).
  const fillsScreen = vh <= 500 && own.top <= hudBottom + 48 && own.bottom >= vh - 24;
  const minList = fillsScreen ? Math.min(args.minList, args.minListFull) : args.minList;
  if (fillsScreen) notes.push("fills the screen below the top bar");
  let listHeight = 0;
  if (args.hud) {
    // No list of its own.
  } else if (!list) {
    problems.push("the window has no body or list");
  } else {
    const listBox = visibleBox(list);
    listHeight = round(height(listBox));
    const need = Math.min(minList, list.scrollHeight);
    if (height(listBox) + tol < need) {
      problems.push(
        `list (${describe(list)}) shows ${listHeight} px, needs ${round(need)} px ` +
          `(its content is ${list.scrollHeight} px tall)`,
      );
    }
    if (args.listReachable) {
      const cut = boxOf(list).bottom - listBox.bottom;
      if (cut > tol && list.scrollHeight <= list.clientHeight + tol) {
        problems.push(`list (${describe(list)}) is cut off by ${round(cut)} px and cannot scroll`);
      }
    }
    if (body && body !== list) {
      const bodyBox = visibleBox(body);
      const bodyNeed = Math.min(minList, body.scrollHeight);
      if (height(bodyBox) + tol < bodyNeed) {
        problems.push(`body shows ${round(height(bodyBox))} px, needs ${round(bodyNeed)} px`);
      }
    }

    // Something drawn in the visible part of the list.
    const drawn = [...list.querySelectorAll("*")].some((element) => {
      const leaf =
        element.childElementCount === 0 ||
        /^(IMG|SVG|CANVAS|BUTTON|INPUT|PICTURE)$/i.test(element.tagName);
      if (!leaf || !shown(element)) return false;
      const box = intersect(boxOf(element), listBox);
      return width(box) >= 4 && height(box) >= 4;
    });
    if (!drawn) problems.push(`list (${describe(list)}) shows nothing`);

    if (args.itemSelector) {
      const items = [...panel.querySelectorAll(args.itemSelector)].filter(shown);
      const inView = items.find((item) => {
        const box = visibleBox(item);
        return height(box) >= Math.min(24, height(boxOf(item)) * 0.5) && width(box) >= 4;
      });
      if (!inView) {
        problems.push(`no ${args.itemSelector} in view (${items.length} in the window)`);
      } else {
        const hit = hitInside(visibleBox(inView), panel);
        if (hit !== true)
          problems.push(
            `the first ${args.itemSelector} in view is covered by ${describe(hit)}`,
          );
      }
    }
  }

  return {
    found: true,
    phoneLayout,
    viewport: { width: vw, height: vh },
    panel: {
      top: round(own.top),
      left: round(own.left),
      width: round(width(own)),
      height: round(height(own)),
    },
    listHeight,
    problems,
    notes,
  };
};

/** What the page says about its own input and layout, recorded per profile. */
export interface PageFacts {
  readonly coarse: boolean;
  readonly hoverNone: boolean;
  readonly maxTouchPoints: number;
  readonly phoneLayout: boolean;
  readonly viewport: string;
  readonly visualViewport: string;
  readonly userAgent: string;
}

export const pageFacts = (): PageFacts => ({
  coarse: window.matchMedia("(pointer: coarse)").matches,
  hoverNone: window.matchMedia("(hover: none)").matches,
  maxTouchPoints: navigator.maxTouchPoints,
  phoneLayout: window.matchMedia("(width <= 620px), (height <= 500px)").matches,
  viewport: `${window.innerWidth}x${window.innerHeight}`,
  visualViewport: window.visualViewport
    ? `${Math.round(window.visualViewport.width)}x${Math.round(window.visualViewport.height)}`
    : "none",
  userAgent: navigator.userAgent,
});
