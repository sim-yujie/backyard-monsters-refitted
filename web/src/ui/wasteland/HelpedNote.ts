import { Popup } from "@/ui/Popup";
import { badgeUrl } from "./WastelandRoomHud";
import "@/ui/styles/wasteland-room.css";
import "@/ui/styles/kit-modes.css";

/** The note's words: the caller's "who helped", or the helper's thank-you (patch 11.10). */
const WORDS = {
  helped: { title: "Friends helped", lead: "Your friends answered your call for help:" },
  thanks: { title: "Thanks for helping", lead: "Thank you for answering the call for help:" },
} as const;

export type HelpedNoteKind = keyof typeof WORDS;

/**
 * The "who helped" note (patch 11.9, owner 16 Dec 2026): pops once when the
 * caller opens the Wasteland after a friend's new help, one line a help
 * (`game/wasteland/helped.ts` `helpedNoteLines`), and OK. The Call for help
 * horn beside them, as the yard's badge shows a call. `kind` "thanks" (patch
 * 11.10): the same note thanking the helper (`thanksNoteLines`).
 */
export const helpedNote = (
  host: HTMLElement,
  lines: readonly string[],
  onClose: () => void = () => {},
  kind: HelpedNoteKind = "helped"
): Popup => {
  const words = WORDS[kind];
  const popup = new Popup({ title: words.title, className: `wl-helped-note kit win-wasteland wl-helped-note--${kind}`, onClose });
  const head = document.createElement("div");
  head.className = "wl-helped-note__head";
  const horn = document.createElement("img");
  horn.className = "wl-helped-note__badge";
  horn.src = badgeUrl("call");
  horn.alt = "";
  horn.draggable = false;
  const lead = document.createElement("p");
  lead.className = "wl-helped-note__lead";
  lead.textContent = words.lead;
  head.append(horn, lead);

  const list = document.createElement("ul");
  list.className = "wl-helped-note__list";
  for (const line of lines) {
    const item = document.createElement("li");
    item.className = "wl-helped-note__line kit-plate";
    item.textContent = line;
    list.append(item);
  }

  const actions = document.createElement("div");
  actions.className = "wl-helped-note__actions kit-foot";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn btn--primary wl-helped-note__ok";
  ok.textContent = "OK";
  ok.addEventListener("click", () => popup.close());
  actions.append(ok);

  popup.setContent(head, list, actions);
  return popup.mount(host);
};
