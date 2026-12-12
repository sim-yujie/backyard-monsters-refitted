import { el } from "@/ui/dom";
import { DEMO_EARNED_TITLES } from "@/ui/chat/chatLook";

/**
 * Beta 12 titles, round 1 mock (owner 12 Dec 2026): where the chosen title
 * shows in the profile and how the player picks one. Only shown behind the
 * dev chat-look switch (`chatLook.ts`); the earned list and the choice are
 * made up here until round 2 stores them.
 */

/** The demo player's shown title: null for none. */
let demoShown: string | null = "Deep Diver";

export const demoShownTitle = (): string | null => demoShown;

/** A title chip, as chat shows it. */
export const titleChip = (title: string, extra = ""): HTMLElement =>
  el("span", `title-chip${extra ? ` ${extra}` : ""}`, title);

/**
 * The row under the name: the title chip (or, on the player's own profile,
 * "No title"), and on their own profile a Change button that opens the picker.
 */
export const titleRow = (own: boolean, shown: string | null, onChange: () => void): HTMLElement | null => {
  if (!own && !shown) return null;
  const row = el("div", "profile__title-row");
  if (shown) row.append(titleChip(shown, "profile__title"));
  else row.append(el("span", "profile__title profile__title--none", "No title"));
  if (own) {
    const change = el("button", "btn profile__title-change", "Change title");
    change.type = "button";
    change.setAttribute("aria-label", "Change your title");
    change.addEventListener("click", onChange);
    row.append(change);
  }
  return row;
};

/**
 * The picker: every earned title as a big row with its chip, then None. The
 * shown one is the green row that says "Showing"; a tap shows that one and
 * goes back to the profile.
 */
export const titlePicker = (done: () => void): HTMLElement => {
  const box = el("div", "title-picker");
  box.append(el("p", "title-picker__hint", "Choose an earned title to show with your name."));
  const list = el("ul", "title-picker__list");
  const choices: (string | null)[] = [...DEMO_EARNED_TITLES, null];
  for (const title of choices) {
    const item = el("li", "title-picker__item");
    const pick = el("button", "title-picker__pick");
    pick.type = "button";
    const on = title === demoShown;
    pick.classList.toggle("title-picker__pick--on", on);
    pick.setAttribute("aria-pressed", String(on));
    pick.append(title ? titleChip(title) : el("span", "title-picker__none", "No title"));
    if (on) pick.append(el("span", "title-picker__on", "Showing"));
    pick.addEventListener("click", () => {
      demoShown = title;
      done();
    });
    item.append(pick);
    list.append(item);
  }
  const back = el("button", "btn title-picker__back", "Back");
  back.type = "button";
  back.addEventListener("click", done);
  box.append(list, back);
  return box;
};
