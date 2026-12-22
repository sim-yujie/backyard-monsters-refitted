import { nextFameWeek, whyNoFame } from "@/game/fame/fameText";
import type { HelpedFameRow } from "@/game/wasteland/helped";
import { fameStar } from "@/ui/fame/fameStar";
import { giveFameButton } from "@/ui/fame/GiveFameWindow";
import { Popup } from "@/ui/Popup";
import { badgeUrl } from "./WastelandRoomHud";
import "@/ui/styles/wasteland-room.css";
import "@/ui/styles/kit-modes.css";

const nextFame = (): HTMLElement => {
  const next = document.createElement("p");
  next.className = "wl-helped-note__next";
  next.textContent = whyNoFame({ can: false, reason: "usedThisWeek", nextAt: nextFameWeek() });
  return next;
};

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
 *
 * `fame` (beta 13, `helpedNoteFame`): the lines as rows of a name and what
 * they did, with "Give fame" for each friend it can go to. One fame a week, so
 * once it is given that row says so and the other rows' buttons go.
 */
export const helpedNote = (
  host: HTMLElement,
  lines: readonly string[],
  onClose: () => void = () => {},
  kind: HelpedNoteKind = "helped",
  fame: readonly HelpedFameRow[] = []
): Popup => {
  const words = WORDS[kind];
  const popup = new Popup({ title: words.title, className: `wl-helped-note kit win-wasteland wl-helped-note--${kind}${fame.length > 0 ? " wl-helped-note--fame" : ""}`, onClose });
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
  const offers: HTMLElement[] = [];
  const dropOffers = (): void => {
    for (const offer of offers) offer.remove();
  };
  lines.forEach((line, index) => {
    const item = document.createElement("li");
    item.className = "wl-helped-note__line kit-plate";
    const words = document.createElement("span");
    words.className = "wl-helped-note__words";
    item.append(words);
    const row = fame[index];
    if (row) {
      const name = document.createElement("strong");
      name.className = "wl-helped-note__name";
      name.textContent = row.name;
      const detail = document.createElement("span");
      detail.className = "wl-helped-note__detail";
      detail.textContent = row.detail;
      words.append(name, detail);
      item.classList.add("wl-helped-note__line--fame");
    } else words.textContent = line;
    const to = row?.to;
    if (to) {
      const offer = giveFameButton({
        container: host,
        to,
        give: { can: true },
        quiet: true,
        onGiven: () => {
          dropOffers();
          const given = document.createElement("span");
          given.className = "wl-helped-note__given";
          given.append(fameStar(), "Given");
          item.append(given);
          // Why the other buttons went.
          if (offers.length > 1) actions.prepend(nextFame());
        },
        // Given on another device meanwhile, say.
        onRefused: dropOffers,
      });
      offers.push(offer);
      item.append(offer);
    }
    list.append(item);
  });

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
