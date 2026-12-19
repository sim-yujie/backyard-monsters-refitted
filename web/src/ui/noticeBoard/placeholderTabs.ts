import { fetchAnnouncements, dismissAnnouncement } from "@/api/announcements";
import { markShownOnThisPage } from "@/game/announcements/announcementQueue";
import { eventsFeed } from "@/game/events/eventsFeed";
import { claimableCount } from "@/game/events/eventsModel";
import { boardLink } from "@/game/noticeBoard/boardLinks";
import { utcDayOf } from "@/game/quests/questsModel";
import { waveMarkDue } from "@/game/waves/waveFeed";
import { openNews } from "@/ui/announcements/AnnouncementDialog";
import { el } from "@/ui/dom";
import { modalLayer, openWhatsNew } from "@/ui/events/WhatsNewDialog";
import { registerBoardTab, type BoardContext, type BoardTab, type PosterSpec } from "./contract";
import { posterBody, posterButton, posterHead, posterIcon } from "./poster";

/**
 * PLACEHOLDERS for the Events and News tabs until helper nb-posters'
 * real tabs replace them (`registerBoardTab` with the same id). Each is one
 * plain poster whose button opens the window the tab will replace: the
 * Events page, "What's new", the announcements. They take over no login
 * pop-up, so those still open by themselves (after the board).
 */

const linkPoster = (
  id: string,
  title: string,
  icon: Parameters<typeof posterIcon>[0],
  button: string,
  open: (ctx: BoardContext) => void,
): PosterSpec => ({
  id,
  kind: "note",
  title,
  build: (ctx) => {
    const body = posterBody("nb-link");
    const art = el("div", "nb-link__art");
    art.append(posterIcon(icon, 32));
    body.append(posterHead(title), art, posterButton(button, () => open(ctx)));
    return body;
  },
});

/**
 * What the hidden Events button's red number and swords said (rewards to
 * claim, a wave ready), as a key: the placeholder poster is NEW while it
 * holds something, and again whenever that changes.
 */
const eventsKey = (now: number): string | null => {
  const claims = claimableCount(eventsFeed() ?? []);
  const wave = waveMarkDue(now);
  return claims > 0 || wave ? `events:claim${claims}:wave${wave ? 1 : 0}:${utcDayOf(now)}` : null;
};

export const placeholderEventsTab: BoardTab = {
  id: "events",
  label: "Events",
  icon: "event",
  posters: (ctx) => [
    {
      ...linkPoster("events-page", "Events", "event", "Open the Events page", (inner) => {
        const open = boardLink("eventsPage");
        inner.close();
        open?.();
      }),
      newKey: eventsKey(ctx.now()),
    },
  ],
};

export const placeholderNewsTab: BoardTab = {
  id: "news",
  label: "News",
  icon: "mail",
  posters: () => [
    linkPoster("whats-new", "What's new", "gift", "Read", (ctx) => {
      ctx.close();
      void openWhatsNew({ container: modalLayer() });
    }),
    linkPoster("announcements", "From the team", "mail", "Read", (ctx) => {
      ctx.close();
      void openNews({
        container: modalLayer(),
        load: async () => (await fetchAnnouncements()).announcements,
        onSeen: (ids) => {
          markShownOnThisPage(ids);
          for (const id of ids) void dismissAnnouncement(id).catch(() => undefined);
        },
      });
    }),
  ],
};

/** Registers both placeholders (the real tabs, imported later, replace them). */
export const registerPlaceholderTabs = (): void => {
  registerBoardTab(placeholderEventsTab);
  registerBoardTab(placeholderNewsTab);
};
