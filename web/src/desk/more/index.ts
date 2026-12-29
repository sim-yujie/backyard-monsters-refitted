import "./more.css";
import type { Desk, Screen } from "../frame";
import type { PageId } from "../route";
import { AnnouncementEditor, AnnouncementsPage } from "./announcements";
import { BansPage } from "./bans";
import { ChatPage } from "./chat";
import { DominionPage } from "./dominion";
import { DonePage } from "./done";
import { ErrorsPage } from "./errors";
import { EventRunPage, WeekendRulesPage } from "./eventRun";
import { EventsPage } from "./events";
import { FundPage } from "./fund";
import { HelpersPage } from "./helpers";
import { IdeasPage } from "./ideas";
import { LinesPage } from "./lines";
import { ModeratorsPage } from "./moderators";
import { ModMailPage, ModThreadPage } from "./modmail";
import { MonstersPage } from "./monsters";
import { NumbersPage } from "./numbers";
import { RefusedPage, RefusedPlayerPage } from "./refused";
import { ServerPage } from "./server";
import { SuspiciousPage } from "./suspicious";
import { WastelandPage } from "./wasteland";
import { WatchOnePage, WatchPage } from "./watch";
import { WordsPage } from "./words";

/** The page of an address under More. `id`: one thing of it; an address that names nothing known opens the page itself. */
export const makePage = (desk: Desk, page: PageId, id: string, params: URLSearchParams): Screen => {
  const at = params.get("at");
  const number = /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null;
  switch (page) {
    case "announcements":
      return id === "new" ? new AnnouncementEditor(desk, null) : number ? new AnnouncementEditor(desk, number) : new AnnouncementsPage(desk);
    case "events":
      return id === "rules" ? new WeekendRulesPage(desk) : id ? new EventRunPage(desk, id) : new EventsPage(desk, at);
    case "dominion":
      return new DominionPage(desk);
    case "wasteland":
      return new WastelandPage(desk);
    case "fund":
      return new FundPage(desk);
    case "chat":
      return new ChatPage(desk, at);
    case "lines":
      return new LinesPage(desk, params);
    case "suspicious":
      return new SuspiciousPage(desk);
    case "refused":
      return number ? new RefusedPlayerPage(desk, number) : new RefusedPage(desk);
    case "bans":
      return new BansPage(desk);
    case "watch":
      return number ? new WatchOnePage(desk, number) : new WatchPage(desk);
    case "numbers":
      return new NumbersPage(desk);
    case "monsters":
      return new MonstersPage(desk);
    case "ideas":
      return new IdeasPage(desk);
    case "done":
      return new DonePage(desk, params);
    case "server":
      return new ServerPage(desk, at);
    case "errors":
      return new ErrorsPage(desk, params.get("show"));
    case "helpers":
      return new HelpersPage(desk, at);
    case "moderators":
      return new ModeratorsPage(desk);
    case "modmail":
      return number ? new ModThreadPage(desk, number) : new ModMailPage(desk, params);
    case "words":
      return new WordsPage(desk);
  }
};
