import { fetchAnnouncements, dismissAnnouncement } from "@/api/announcements";
import { markShownOnThisPage } from "@/game/announcements/announcementQueue";
import { boardLink } from "@/game/noticeBoard/boardLinks";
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

export const placeholderEventsTab: BoardTab = {
  id: "events",
  label: "Events",
  icon: "event",
  posters: () => [
    linkPoster("events-page", "Events", "event", "Open the Events page", (ctx) => {
      const open = boardLink("eventsPage");
      ctx.close();
      open?.();
    }),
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
