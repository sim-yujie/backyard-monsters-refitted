import type { StoppedNotice } from "@/app/graphicsStopped";

/**
 * "Graphics stopped" (patch 9.3, `app/graphicsStopped.ts`): the browser took the game's graphics
 * away and did not give them back, so the yard or the map is blank. Like "Graphics are off"
 * (`GraphicsOffNotice.ts`) it is plain HTML in the game's window (`.panel`, painted by the Modern
 * or Classic skin) over a dimmed screen, so it shows with nothing drawn behind it. One Reload
 * button; no close, since nothing else works until the graphics come back (then it goes by itself).
 * Styles: `ui.css` ("Graphics stopped").
 */

export const GRAPHICS_STOPPED_TITLE = "Graphics stopped";
/** Two short lines, always two (neon r1: one line on a wide screen, two elsewhere, read unevenly). */
export const GRAPHICS_STOPPED_LINES: readonly string[] = ["Your yard is safe.", "Reload to continue."];
export const GRAPHICS_STOPPED_RELOAD = "Reload";

/** Builds the message, not yet on the page. */
const build = (onReload: () => void): HTMLElement => {
  const backdrop = document.createElement("div");
  backdrop.className = "popup-backdrop graphics-stopped";

  const panel = document.createElement("section");
  panel.className = "panel graphics-stopped__panel kit win-popup";
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-labelledby", "graphics-stopped-title");
  panel.setAttribute("aria-describedby", "graphics-stopped-text");

  const titlebar = document.createElement("header");
  titlebar.className = "panel__titlebar";
  const title = document.createElement("h2");
  title.className = "panel__title";
  title.id = "graphics-stopped-title";
  title.textContent = GRAPHICS_STOPPED_TITLE;
  titlebar.append(title);

  const body = document.createElement("div");
  body.className = "panel__body graphics-stopped__body";

  const text = document.createElement("p");
  text.className = "graphics-stopped__text";
  text.id = "graphics-stopped-text";
  GRAPHICS_STOPPED_LINES.forEach((line, index) => {
    if (index > 0) text.append(document.createElement("br"));
    text.append(line);
  });

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--primary graphics-stopped__reload";
  button.textContent = GRAPHICS_STOPPED_RELOAD;
  button.addEventListener("click", () => {
    button.disabled = true;
    onReload();
  });

  body.append(text, button);
  panel.append(titlebar, body);
  backdrop.append(panel);
  return backdrop;
};

/**
 * The message for {@link watchGraphicsStopped}: shown in `host` (the game's root) on top of
 * everything, taken away again when the graphics come back. `onReload` runs on the button.
 */
export const graphicsStoppedNotice = (host: HTMLElement, onReload: () => void = () => window.location.reload()): StoppedNotice => {
  let element: HTMLElement | null = null;
  return {
    show() {
      if (element) return;
      element = build(onReload);
      host.append(element);
      element.querySelector<HTMLButtonElement>(".graphics-stopped__reload")?.focus();
    },
    hide() {
      element?.remove();
      element = null;
    },
  };
};

/**
 * The message as it shows, for the layout check and screenshots (`VITE_LAYOUT_CHECK`, a dev build):
 * Reload does nothing here. Returns the function that takes it away.
 */
export const previewGraphicsStopped = (host: HTMLElement): (() => void) => {
  const notice = graphicsStoppedNotice(host, () => undefined);
  notice.show();
  return () => notice.hide();
};
