import { dockButton } from "@/ui/yard/YardDock";
import { el } from "@/ui/dom";
import { openNoticeBoard, type BoardLook, type BoardTab, type NoticeBoardProto } from "@/ui/noticeBoard/NoticeBoardProto";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * PROTOTYPE ONLY (proto/notice-board): with `?nb=a|b|c` in the address the
 * Events button's spot holds the Notice Board button, glowing as "something
 * new", and it opens the prototype board in that look. `&nbtab=events`,
 * `&nbnew=1` (new player) and `&nbopen=1` (open by itself) are for the
 * pictures; `window.__nb` drives it from a test script. Without `?nb=`
 * nothing changes, so the tutorial and every player are untouched.
 */

const param = (name: string): string | null => new URLSearchParams(window.location.search).get(name);

/** The button's picture: a tiny cork board on its post with three pinned notes. */
const boardArt = (): HTMLElement => {
  const art = el("span", "nb-door__art");
  art.append(el("span", "nb-door__post"), el("span", "nb-door__board"));
  const board = art.lastElementChild as HTMLElement;
  for (let i = 0; i < 3; i += 1) board.append(el("span", `nb-door__note nb-door__note--${i}`));
  return art;
};

declare global {
  interface Window {
    __nb?: {
      open(look: BoardLook, tab?: BoardTab, newPlayer?: boolean): void;
      close(): void;
      tab(tab: BoardTab): void;
      midSwipe(fraction: number): void;
      goTo(index: number): void;
    };
  }
}

export const noticeBoardProtoPlugin: YardPlugin = (mounts) => {
  const lookParam = param("nb");
  if (mounts.store.kind !== "main" || (lookParam !== "a" && lookParam !== "b" && lookParam !== "c")) return;
  let look: BoardLook = lookParam;
  let board: NoticeBoardProto | null = null;
  document.body.classList.add("nb-proto");

  const open = (which: BoardLook = look, tab: BoardTab = (param("nbtab") as BoardTab | null) ?? "today", newPlayer = param("nbnew") === "1"): void => {
    board?.close();
    look = which;
    board = openNoticeBoard({
      look: which,
      tab,
      newPlayer,
      container: mounts.overlay.modal,
      onClose: () => {
        board = null;
        element.setAttribute("aria-expanded", "false");
      },
    });
    element.setAttribute("aria-expanded", "true");
  };

  const { element, disc } = dockButton("board", "Notice Board", boardArt(), () => (board ? board.close() : open()));
  element.classList.add("events-door", "nb-door", "nb-door--glow");
  const badge = el("span", "yard-dock__badge events-badge", "4");
  disc.append(badge);
  element.setAttribute("aria-label", "Notice Board. 4 new");
  mounts.dock.element.append(element);

  window.__nb = {
    open: (which, tab, newPlayer) => open(which, tab, newPlayer),
    close: () => board?.close(),
    tab: (tab) => board?.show(tab),
    midSwipe: (fraction) => board?.midSwipe(fraction),
    goTo: (index) => board?.goTo(index),
  };

  const timer = param("nbopen") === "1" ? setTimeout(() => open(), 1500) : null;
  return () => {
    if (timer !== null) clearTimeout(timer);
    board?.close();
    element.remove();
    document.body.classList.remove("nb-proto");
    delete window.__nb;
  };
};

YARD_PLUGINS.push(noticeBoardProtoPlugin);
