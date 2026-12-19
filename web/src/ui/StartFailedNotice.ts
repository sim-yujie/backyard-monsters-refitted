/**
 * "The game could not start" (`main.ts`): any start failure other than
 * graphics switched off (`GraphicsOffNotice.ts`). Plain HTML, as nothing else
 * of the game is up: the game's window in the junkyard kit (window roll-out
 * batch 9) over the page's dark background, the words and a Reload. The
 * error itself is in the console.
 */
export const START_FAILED_TEXT = "The game could not start.";

export const showStartFailedNotice = (
  host: HTMLElement,
  reload: () => void = () => window.location.reload(),
): HTMLElement => {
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

  const actions = document.createElement("div");
  actions.className = "boot-window__actions";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--primary";
  button.textContent = "Reload";
  button.addEventListener("click", () => reload());
  actions.append(button);

  body.append(text, actions);
  panel.append(titlebar, body);
  backdrop.append(panel);
  host.append(backdrop);
  button.focus();
  return backdrop;
};
