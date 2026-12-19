/**
 * "The game could not start" (`main.ts`): any start failure other than
 * graphics switched off (`GraphicsOffNotice.ts`). Plain HTML, as nothing else
 * of the game is up: the game's window in the junkyard kit (window roll-out
 * batch 9) over the page's dark background, the words and a Reload. Since
 * patch 12.1 (bug report 112) also what to try, when there is something
 * (`app/startFailure.ts`), and the error's own words, small, for a screenshot.
 */
export const START_FAILED_TEXT = "The game could not start.";

export interface StartFailedOptions {
  /** What the player can try before Reload; left out when there is nothing better. */
  readonly hint?: string | null;
  /** The error's own words, shown small. */
  readonly reason?: string | null;
  readonly reload?: () => void;
}

/** The longest reason shown; the dashboard has the whole of it. */
const REASON_MAX = 160;

export const showStartFailedNotice = (host: HTMLElement, options: StartFailedOptions = {}): HTMLElement => {
  const reload = options.reload ?? (() => window.location.reload());
  host.querySelector(".start-failed")?.remove();

  const backdrop = document.createElement("div");
  backdrop.className = "popup-backdrop start-failed";

  const panel = document.createElement("section");
  panel.className = "panel start-failed__panel kit win-boot";
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-labelledby", "start-failed-title");
  panel.setAttribute("aria-describedby", "start-failed-text");

  const titlebar = document.createElement("header");
  titlebar.className = "panel__titlebar";
  const title = document.createElement("h2");
  title.className = "panel__title";
  title.id = "start-failed-title";
  title.textContent = "Backyard Monsters";
  titlebar.append(title);

  const body = document.createElement("div");
  body.className = "panel__body boot-window boot-window--failed";

  const text = document.createElement("p");
  text.className = "boot-status";
  text.id = "start-failed-text";
  text.textContent = START_FAILED_TEXT;
  body.append(text);

  if (options.hint) {
    const hint = document.createElement("p");
    hint.className = "start-failed__hint";
    hint.id = "start-failed-hint";
    hint.textContent = options.hint;
    panel.setAttribute("aria-describedby", "start-failed-text start-failed-hint");
    body.append(hint);
  }
  if (options.reason) {
    const reason = document.createElement("p");
    reason.className = "start-failed__reason";
    reason.textContent = options.reason.length > REASON_MAX ? `${options.reason.slice(0, REASON_MAX - 1)}…` : options.reason;
    body.append(reason);
  }

  const actions = document.createElement("div");
  actions.className = "boot-window__actions";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--primary";
  button.textContent = "Reload";
  button.addEventListener("click", () => reload());
  actions.append(button);

  body.append(actions);
  panel.append(titlebar, body);
  backdrop.append(panel);
  host.append(backdrop);
  button.focus();
  return backdrop;
};
