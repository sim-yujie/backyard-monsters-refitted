import { registerEventsTab, resetEventsTab } from "@/ui/noticeBoard/events/eventsTab";
import { registerNewsTab, resetNewsTab } from "@/ui/noticeBoard/news/newsTab";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * The Notice Board's Events and News tabs (beta 12, helper nb-posters): they
 * replace the board's placeholders by registering after them (this file is
 * imported after `plugins/noticeBoard.ts`). The tabs follow the board's
 * context from its first count; when the own yard goes, they let it go.
 */
registerEventsTab();
registerNewsTab();

// Where the board is: every own yard (the Events tab sends an outpost or the Inferno home).
export const noticeBoardPostersPlugin: YardPlugin = () => () => {
  resetEventsTab();
  resetNewsTab();
};

YARD_PLUGINS.push(noticeBoardPostersPlugin);
