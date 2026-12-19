/**
 * Sets an element's words the cheap way: an element holding one text node
 * gets that node's text changed in place, and the same words change nothing.
 *
 * `textContent = …` takes the old text node out and puts a new one in, and
 * the page's `:has()` rules make the browser restyle the whole page for any
 * node put in or taken out under the HUD (about 2 ms on a PC, 10 to 30 ms on
 * a slow phone, more with the chat open; bug report 113, 19 Dec 2026).
 * Changing a text node's words in place restyles nothing.
 */
export const setText = (element: Element, text: string): void => {
  const only = element.firstChild;
  if (only instanceof Text && only === element.lastChild) {
    if (only.data !== text) only.data = text;
    return;
  }
  if (element.textContent !== text || element.childNodes.length > 1) element.textContent = text;
};
