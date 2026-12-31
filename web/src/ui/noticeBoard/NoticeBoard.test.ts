// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { el } from "@/ui/dom";
import { Popup } from "@/ui/Popup";
import { openBig, openBigView } from "./bigView";
import { registerBoardTab, resetBoardTabs, type BoardContext, type PosterSpec } from "./contract";
import { NoticeBoard } from "./NoticeBoard";

/**
 * The board shell (beta 12): a pop-up or a big poster opened from a poster
 * takes Escape first and gives focus back to the poster; the page dots are
 * finger-sized buttons; World chat fades while the board is open.
 */

let modal: HTMLElement;
let popups: Popup[] = [];
let boards: NoticeBoard[] = [];

const ctxOf = (): BoardContext =>
  ({
    mounts: { overlay: { modal, content: modal } } as unknown as YardMounts,
    view: null,
    quests: null,
    now: () => 0,
    phone: () => false,
    isNew: () => false,
    markSeen: vi.fn(),
    claiming: () => null,
    claimLogin: async () => null,
    claimAll: async () => undefined,
    claimQuest: async () => null,
    claimBonus: async () => null,
    swapQuest: async () => null,
    alerts: { list: [], failed: false, unread: 0, load: async () => undefined, markRead: async () => undefined },
    open: vi.fn(),
    close: vi.fn(),
    changed: vi.fn(),
  }) as BoardContext;

const poster = (id: string, onPress: (button: HTMLButtonElement) => void): PosterSpec => ({
  id,
  kind: "note",
  title: `Poster ${id}`,
  build: () => {
    const body = el("div", "nb-poster__body");
    const button = el("button", `press-${id}`, "Open");
    button.type = "button";
    button.addEventListener("click", () => onPress(button));
    body.append(button);
    return body;
  },
});

const openPopup = (): Popup => {
  const popup = new Popup({ title: "From a poster" }).mount(modal);
  popups.push(popup);
  return popup;
};

const boardOf = (): NoticeBoard => {
  const board = new NoticeBoard({ container: modal, ctx: ctxOf(), tab: "today" });
  boards.push(board);
  return board;
};

const escape = (target: EventTarget = document.activeElement ?? document.body): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
};

beforeEach(() => {
  document.body.replaceChildren();
  modal = el("div", "overlay__layer overlay__layer--modal");
  document.body.append(modal);
  resetBoardTabs();
  registerBoardTab({
    id: "today",
    label: "Today",
    icon: "goals",
    posters: (ctx) => [poster("a", () => openPopup()), poster("b", () => openBigView({ ctx, kind: "note", title: "Big", content: () => el("p", "", "Big") }))],
  });
});

afterEach(() => {
  for (const popup of popups) popup.close();
  for (const board of boards) board.close();
  popups = [];
  boards = [];
  resetBoardTabs();
});

describe("a pop-up opened from a poster", () => {
  it("Escape closes the pop-up, not the board, and focus goes back to the poster", async () => {
    const board = boardOf();
    const press = modal.querySelector<HTMLButtonElement>(".press-a")!;
    press.focus();
    press.click();
    expect(popups).toHaveLength(1);
    escape();
    await flush();
    expect(popups[0]!.element.isConnected).toBe(false);
    expect(board.isOpen).toBe(true);
    expect(document.activeElement).toBe(press);
    escape();
    expect(board.isOpen).toBe(false);
  });

  it("the board's Tab trap leaves the pop-up's focus alone", () => {
    boardOf();
    modal.querySelector<HTMLButtonElement>(".press-a")!.click();
    const inPopup = document.activeElement;
    expect(popups[0]!.backdrop.contains(inPopup)).toBe(true);
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    inPopup!.dispatchEvent(tab);
    expect(popups[0]!.backdrop.contains(document.activeElement)).toBe(true);
  });

  it("focus comes back to the same poster when the tab was drawn again under the pop-up", async () => {
    const board = boardOf();
    modal.querySelector<HTMLButtonElement>(".press-a")!.focus();
    modal.querySelector<HTMLButtonElement>(".press-a")!.click();
    board.update();
    popups[0]!.close();
    await flush();
    expect(document.activeElement?.classList.contains("press-a")).toBe(true);
  });
});

describe("a big poster", () => {
  it("Escape closes it first and focus goes back to its button; a pop-up over it closes before it", async () => {
    const board = boardOf();
    const press = modal.querySelector<HTMLButtonElement>(".press-b")!;
    press.focus();
    press.click();
    const big = openBig();
    expect(big?.isOpen).toBe(true);
    openPopup();
    escape();
    expect(big?.isOpen).toBe(true);
    escape();
    expect(big?.isOpen).toBe(false);
    expect(board.isOpen).toBe(true);
    await flush();
    expect(document.activeElement).toBe(press);
  });
});

describe("the shell", () => {
  it("page dots are buttons that bring their poster to the middle", () => {
    const board = boardOf();
    const goTo = vi.spyOn(board, "goTo").mockImplementation(() => undefined);
    const dots = [...modal.querySelectorAll<HTMLButtonElement>(".nb__dot")];
    expect(dots).toHaveLength(2);
    expect(dots.every((dot) => dot.tagName === "BUTTON" && dot.getAttribute("aria-label")?.includes("of 2"))).toBe(true);
    dots[1]!.click();
    expect(goTo).toHaveBeenCalledWith(1);
  });

  it("World chat fades while the board is open (nb-open on the page)", () => {
    const board = boardOf();
    expect(document.documentElement.classList.contains("nb-open")).toBe(true);
    board.close();
    expect(document.documentElement.classList.contains("nb-open")).toBe(false);
  });

  it("shows a tab's small line under the posters, and none on a tab without one", () => {
    registerBoardTab({
      id: "today",
      label: "Today",
      icon: "goals",
      posters: () => [poster("a", () => undefined)],
      strip: () => el("button", "line-here", "First steps 0/4"),
    });
    registerBoardTab({ id: "news", label: "News", icon: "goals", posters: () => [poster("n", () => undefined)] });
    const board = boardOf();
    const strip = modal.querySelector<HTMLElement>(".nb__strip")!;
    expect(strip.hidden).toBe(false);
    expect(strip.querySelector(".line-here")).not.toBeNull();
    expect(modal.querySelectorAll(".nb__dot")).toHaveLength(1);
    board.show("news");
    expect(strip.hidden).toBe(true);
    expect(strip.childElementCount).toBe(0);
  });
});
