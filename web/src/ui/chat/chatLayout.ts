/**
 * Where World chat opens on a computer or an iPad (owner, beta 12, 16 Dec
 * 2026: the open chat covered the "Your yards" list). Three directions are
 * built so the owner can compare them in real screenshots; chat-ticker.css
 * places the chat (and the yard switcher) by `data-chat-layout` on <html>:
 *
 * - `a`: the yard switcher's capsule moves to the top left, under the row
 *   of round buttons, and its list opens downward (beside an open chat).
 *   The folded ticker takes the capsule's old place above Map and Friends,
 *   and the open chat grows straight up out of it.
 * - `b`: the open chat is a tall drawer against the left edge. Where the
 *   screen is wide enough, Map, Friends and the capsule step right beside
 *   it; elsewhere it stops above them, and the yards list opens beside it.
 * - `c`: the ticker stays beside Friends; the open chat stands in the
 *   bottom-right corner above Collect all and the right-hand buttons,
 *   under the Notice Board's button, so it never meets the yards list.
 *
 * On a phone, either way up, all three are the same bottom sheet
 * (ChatBox's sheet). Players get {@link DEFAULT_CHAT_LAYOUT}; `?chatlayout=`
 * picks another only in a dev build or the layout check's own build.
 */
export type ChatLayout = "a" | "b" | "c";

export const CHAT_LAYOUTS: readonly ChatLayout[] = ["a", "b", "c"];

/** What players get. */
export const DEFAULT_CHAT_LAYOUT: ChatLayout = "a";

/** Whether `?chatlayout=` may pick a direction: a dev build or the layout check's. */
const canPick = (): boolean => import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1";

/** The direction `search` asks for (`?chatlayout=b`) when picking is allowed; the default otherwise. */
export const chatLayoutFrom = (search: string, allowed: boolean = canPick()): ChatLayout => {
  if (!allowed) return DEFAULT_CHAT_LAYOUT;
  const asked = new URLSearchParams(search).get("chatlayout")?.toLowerCase();
  return CHAT_LAYOUTS.find((layout) => layout === asked) ?? DEFAULT_CHAT_LAYOUT;
};

/** Marks <html> with the direction for the stylesheets; returns it. */
export const applyChatLayout = (
  root: HTMLElement = document.documentElement,
  search: string = location.search,
): ChatLayout => {
  const layout = chatLayoutFrom(search);
  root.dataset["chatLayout"] = layout;
  return layout;
};
