/**
 * Why a greyed button cannot be pressed, in a short bubble over it on a tap
 * (owner, desk win-layout1, 17 Dec 2026: damaged=tap; rules 7 and 8 in
 * notes/decisions/window-layout.md). The card says nothing about it until
 * the player asks: no "Repair first" line, no "Take the monsters out" line.
 *
 * Chrome sends no pointer events over a disabled button, not even to its
 * parents, so the button goes in a wrapper (`whyWrap`) and CSS lets taps on
 * a disabled one fall through to it (`.why-wrap > :disabled`). The reason is
 * the button's own tooltip (`title`), which a mouse and a screen reader
 * already had, or `data-why`.
 *
 * The bubble lives on `document.body`, fixed over the button, so the card's
 * scroll box cannot cut it off. One at a time; it goes after a few seconds,
 * on the next press anywhere, a scroll or Escape.
 */

/** How long a bubble stays when nothing else closes it. */
export const WHY_SHOW_MS = 2600;

let open: { bubble: HTMLElement; timer: number; dispose: () => void } | null = null;

/** Closes the bubble showing, if any. */
export const hideWhy = (): void => {
  if (!open) return;
  const { bubble, timer, dispose } = open;
  open = null;
  window.clearTimeout(timer);
  dispose();
  bubble.remove();
};

/** Shows `text` in a bubble over `anchor`, or under it where buttons stand over it (`side`). */
export const showWhy = (anchor: HTMLElement, text: string, side: "above" | "below" = "above"): HTMLElement => {
  hideWhy();
  const bubble = document.createElement("div");
  bubble.className = "why-bubble";
  bubble.setAttribute("role", "status");
  bubble.textContent = text;
  document.body.append(bubble);

  const rect = anchor.getBoundingClientRect();
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;
  const margin = 8;
  const left = Math.min(
    Math.max(margin, rect.left + rect.width / 2 - width / 2),
    Math.max(margin, window.innerWidth - width - margin),
  );
  // Above the button; under it when there is no room above.
  const above = side === "above" && rect.top - height - 10 >= margin;
  const top = above ? rect.top - height - 10 : rect.bottom + 10;
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
  bubble.classList.toggle("why-bubble--below", !above);
  // The arrow points at the button's middle wherever the bubble was pushed.
  bubble.style.setProperty("--why-arrow", `${Math.round(rect.left + rect.width / 2 - left)}px`);

  const close = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.key !== "Escape") return;
    hideWhy();
  };
  // The press that opened it is over by now: listen from the next one.
  const listen = window.setTimeout(() => {
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    document.addEventListener("scroll", close, true);
  }, 0);
  const dispose = (): void => {
    window.clearTimeout(listen);
    document.removeEventListener("pointerdown", close, true);
    document.removeEventListener("keydown", close, true);
    document.removeEventListener("scroll", close, true);
  };
  open = { bubble, timer: window.setTimeout(hideWhy, WHY_SHOW_MS), dispose };
  return bubble;
};

/** The reason a disabled `button` gives, or null. */
const reasonOf = (button: HTMLElement): string | null => {
  const why = button.dataset["why"] ?? button.title;
  return why ? why : null;
};

/**
 * `button` in a wrapper that, when the button is disabled and says why,
 * shows the reason in a bubble on a tap. An enabled button works as before.
 */
export const whyWrap = (button: HTMLElement, className?: string): HTMLElement => {
  const wrap = document.createElement("span");
  wrap.className = className ? `why-wrap ${className}` : "why-wrap";
  wrap.append(button);
  wrap.addEventListener("click", (event) => {
    // Only a tap that fell through a disabled button lands on the wrapper itself.
    if (event.target !== wrap && event.target !== button) return;
    if (!(button instanceof HTMLButtonElement) || !button.disabled) return;
    if (button.getAttribute("aria-busy") === "true") return;
    const reason = reasonOf(button);
    if (reason) showWhy(button, reason);
  });
  return wrap;
};

/**
 * Like {@link whyWrap}, for a row of buttons that other code moves in and
 * out (the map's base window): a tap on a greyed button in `area` shows its
 * reason. CSS lets the tap fall through a disabled button to the row
 * (`.why-area > :disabled`); the row finds the button under the tap.
 */
export const whyArea = (area: HTMLElement): HTMLElement => {
  area.classList.add("why-area");
  area.addEventListener("click", (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    const hit = [...area.querySelectorAll<HTMLButtonElement>("button:disabled")].find((button) => {
      if (button.hidden || button.getAttribute("aria-busy") === "true") return false;
      const rect = button.getBoundingClientRect();
      return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    });
    if (!hit) return;
    const reason = reasonOf(hit);
    if (reason) showWhy(hit, reason);
  });
  return area;
};
