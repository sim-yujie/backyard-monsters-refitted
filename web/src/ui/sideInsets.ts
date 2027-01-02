/**
 * The notch's margin on a phone held sideways.
 *
 * The page asks for the whole screen (`viewport-fit=cover`) and keeps its
 * buttons clear of the notch with `env(safe-area-inset-left / right)`. Chrome
 * on an iPhone already keeps the page clear of it, yet still reports the
 * insets, so the margin was there twice and the HUD stood off centre (report
 * 147). The stylesheets read `var(--safe-left, env(...))`, and here the two
 * are set to 0 while the browser does the keeping.
 */

export interface SideInsetFacts {
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** The screen's longer side: an iPhone's `screen.width` stays the upright one. */
  readonly screenLong: number;
  readonly left: number;
  readonly right: number;
}

/** Whether the browser has already left the insets out of the page. */
export const insetsAlreadyKept = ({ pageWidth, pageHeight, screenLong, left, right }: SideInsetFacts): boolean =>
  left + right > 0 && pageWidth > pageHeight && pageWidth <= screenLong - left - right;

const readInsets = (): { left: number; right: number } => {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;" +
    "padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)";
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const insets = { left: parseFloat(style.paddingLeft) || 0, right: parseFloat(style.paddingRight) || 0 };
  probe.remove();
  return insets;
};

const update = (): void => {
  const root = document.documentElement;
  const kept = insetsAlreadyKept({
    pageWidth: root.clientWidth,
    pageHeight: root.clientHeight,
    screenLong: Math.max(screen.width, screen.height),
    ...readInsets(),
  });
  for (const name of ["--safe-left", "--safe-right"]) {
    if (kept) root.style.setProperty(name, "0px");
    else root.style.removeProperty(name);
  }
};

/** Checks now and whenever the page changes size (the phone is turned). */
export const installSideInsets = (): void => {
  update();
  window.addEventListener("resize", update);
};
