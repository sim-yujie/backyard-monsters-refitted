import { announcementImageUrl, dismissAnnouncement, fetchAnnouncements, type Announcement } from "@/api/announcements";
import { fetchServerFund, type ServerFund } from "@/api/serverFund";
import { markShownOnThisPage } from "@/game/announcements/announcementQueue";
import { latestRelease, localSeen, markSeen } from "@/game/events/whatsNew";
import { CHANGELOG, type ChangelogRelease } from "@/data/changelog";
import { announcementContent, paragraphsOf } from "@/ui/announcements/announcementContent";
import { announcementGift, onGiftClaimed } from "@/ui/announcements/announcementGift";
import { el } from "@/ui/dom";
import { releaseBody } from "@/ui/events/WhatsNewDialog";
import { gameIcon } from "@/ui/gameIcon";
import { openSupportPanel } from "@/ui/support/SupportPanel";
import "@/ui/announcements/announcements.css";
import "@/ui/events/whats-new.css";
import { openBigView } from "../bigView";
import { registerBoardTab, type BoardContext, type BoardTab, type PosterSpec } from "../contract";
import { posterBody, posterButton, posterHead, posterPicture, progressBar } from "../poster";
import { artUrl } from "@/artUrl";

/**
 * The Notice Board's News tab (beta 12, owner 14 Dec 2026): "What's new" and
 * the owner's announcements as posters, in place of their login pop-ups.
 *
 * - **What's new**: the newest release as a little newspaper, its first card's
 *   picture as the front page and the next three small; tapping it opens every
 *   card big. Showing it marks the release seen, as the pop-up did.
 * - **Announcements**: one poster each, newest first, with its own picture or
 *   a template (a gift box for a gift, a sealed letter otherwise), its first two
 *   lines and its gift's Claim in one row; a tap anywhere else opens it whole,
 *   and "Read more" shows only when the words are cut off (owner, 20 Dec 2026).
 *   Showing them does what the
 *   Account menu's News did: each the player had not dismissed is dismissed.
 * - **Server fund** (owner, 15 Dec 2026), right after What's new: this
 *   month's donations against the server's monthly cost, both typed by the
 *   owner on the dashboard, and a button to the Support panel. Hidden while
 *   the owner has set no monthly cost.
 * - **Past updates** (owner, 15 Dec 2026): the {@link PAST_BUGLES} releases
 *   before the newest each get their own Bugle, the same newspaper as What's
 *   new; the ones older still lie in one "Older updates" pile, opened big.
 *
 * Order: a gift to claim, What's new, Server fund, the other announcements,
 * the past Bugles (newest first), the Older updates pile.
 *
 * The list (and the fund) is read when the tab is first counted, again when it is shown after
 * a while, and after a gift is claimed.
 */

/** How long a read of the announcements is fresh while News is shown. */
const NEWS_FRESH_MS = 120_000;

interface NewsFeed {
  list: Announcement[] | null;
  /** This month's server fund; null while unread, unreadable or with no monthly cost set. */
  fund: ServerFund | null;
  readAt: number;
  loading: boolean;
  failed: boolean;
}

const emptyFeed = (): NewsFeed => ({ list: null, fund: null, readAt: 0, loading: false, failed: false });

/** The newest board's news. A new board starts a new feed, and a read still on its way for the old one is dropped. */
let feed = emptyFeed();
let boardCtx: BoardContext | null = null;
/** Every board followed so far: an older one never takes the tab back, or two would make each other read without end. */
const followed = new WeakSet<BoardContext>();
let stopGifts: (() => void) | null = null;
/** Announcements dismissed from this page, so a redraw does not send it again. */
const dismissedHere = new Set<number>();
/** Releases marked seen from this page. */
const releasesSeen = new Set<string>();

const load = (ctx: BoardContext): void => {
  const mine = feed;
  if (mine.loading) return;
  mine.loading = true;
  const news = fetchAnnouncements().then(
    (answer) => {
      mine.list = answer.announcements;
      mine.failed = false;
    },
    () => {
      mine.failed = mine.list === null;
    },
  );
  // The fund's read failing only keeps what was shown (or no card): it never fails the tab.
  const fund = fetchServerFund().then(
    (answer) => {
      mine.fund = answer.fund ?? null;
    },
    () => undefined,
  );
  void Promise.all([news, fund]).finally(() => {
    mine.loading = false;
    mine.readAt = Date.now();
    // Another yard's board has the tab now.
    if (feed === mine) ctx.changed();
  });
};

/** The gift an announcement holds, or null. */
const giftOf = (item: Announcement): { id: number; shiny: number; glimmers: number } | null => {
  const shiny = Math.max(0, item.shiny ?? 0);
  const glimmers = Math.max(0, item.glimmers ?? 0);
  return shiny > 0 || glimmers > 0 ? { id: item.id, shiny, glimmers } : null;
};

/** The gift's row with its Claim; a claim updates the list so a redraw shows it claimed. */
const giftRow = (ctx: BoardContext, item: Announcement): HTMLElement | null => {
  const gift = giftOf(item);
  if (!gift) return null;
  return announcementGift({
    ...gift,
    claimed: item.claimed === true,
    onClaimed: () => {
      feed.list = feed.list?.map((one) => (one.id === item.id ? { ...one, claimed: true } : one)) ?? null;
      ctx.changed();
    },
  }).element;
};

/** Does what the Account menu's News does for an announcement the player now sees. */
const noteSeen = (item: Announcement): void => {
  if (item.dismissed || dismissedHere.has(item.id)) return;
  dismissedHere.add(item.id);
  markShownOnThisPage([item.id]);
  void dismissAnnouncement(item.id).catch(() => undefined);
};

/* ── What's new ────────────────────────────────────────────────────────── */

const releaseKey = (release: ChangelogRelease): string => `whatsnew:${release.version}`;

/** A release's cards, big. */
const openReleaseBig = (ctx: BoardContext, releases: readonly ChangelogRelease[], title: string): void => {
  openBigView({
    ctx,
    kind: "whatsnew",
    title,
    art: null,
    content: () => {
      const box = el("div", "nb-big__card whats-new");
      const [first, ...older] = releases;
      if (!first) return box;
      box.append(el("p", "whats-new__release", first.title), ...releaseBody(first));
      for (const release of older) {
        const details = el("details", "whats-new__older");
        details.append(el("summary", "whats-new__older-summary", release.title), ...releaseBody(release));
        box.append(details);
      }
      return box;
    },
  });
};

/** How many releases before the newest get their own Bugle (owner, 15 Dec 2026); older ones lie in one pile. */
export const PAST_BUGLES = 6;

/**
 * A release as "The Backyard Bugle": front-page picture and headline, three
 * small ones, Read. The newest is What's new (NEW until seen, and shown marks
 * it seen, as the pop-up did); a past one is the same paper, never NEW.
 */
const buglePoster = (release: ChangelogRelease, latest: boolean): PosterSpec => ({
  id: latest ? "whats-new" : `bugle-${release.version}`,
  kind: "whatsnew",
  title: latest ? `What's new: ${release.title}` : `The Backyard Bugle: ${release.title}`,
  size: "big",
  newKey: latest ? releaseKey(release) : null,
  build: (ctx) => {
    // The newest poster replaces the login pop-up: being shown marks the release seen.
    if (latest && !releasesSeen.has(release.version)) {
      releasesSeen.add(release.version);
      void markSeen(release.version);
    }
    const body = posterBody("nb-paper");
    const mast = el("div", "nb-paper__mast");
    mast.append(el("span", "nb-paper__name", "The Backyard Bugle"), el("span", "nb-paper__issue", release.title));
    const [lead, ...rest] = release.cards;
    const open = (): void => openReleaseBig(ctx, [release], `${latest ? "What's new" : "The Backyard Bugle"}: ${release.title}`);
    body.append(mast);
    if (lead) {
      const front = el("figure", "nb-paper__lead");
      const photo = posterPicture(lead.image, "nb-paper__photo");
      front.append(photo, el("figcaption", "nb-paper__headline", lead.title));
      front.addEventListener("click", open);
      body.append(front);
    }
    const more = el("div", "nb-paper__more");
    for (const card of rest.slice(0, 3)) {
      const small = el("figure", "nb-paper__small");
      small.append(posterPicture(card.image, "nb-paper__photo"), el("figcaption", "nb-paper__caption", card.title));
      small.addEventListener("click", open);
      more.append(small);
    }
    if (more.childElementCount > 0) body.append(more);
    body.append(posterButton("Read", open, "ghost"));
    return body;
  },
});

/** The releases older than the past Bugles: one pile, the newest's picture on top, opened big with every one. */
const olderPoster = (older: readonly ChangelogRelease[]): PosterSpec | null => {
  if (older.length === 0) return null;
  return {
    id: "older-updates",
    kind: "past",
    title: "Older updates",
    build: (ctx) => {
      const body = posterBody("nb-past");
      const open = (): void => openReleaseBig(ctx, older, "Older updates");
      const pile = el("div", "nb-past__pile");
      for (const release of older.slice(0, 3).reverse()) {
        const card = release.cards[0];
        if (card) pile.append(posterPicture(card.image, "nb-past__photo"));
      }
      pile.addEventListener("click", open);
      body.append(posterHead("Older updates", older.map((release) => release.title).slice(0, 3).join(" · ")), pile, posterButton("Read", open, "ghost"));
      return body;
    },
  };
};

/* ── Server fund ───────────────────────────────────────────────────────── */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "$18", "$18.50". */
export const dollars = (amount: number): string => {
  const value = Math.round(Math.max(0, amount) * 100) / 100;
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
};

/** The fund's words (owner, 15 Dec 2026): short of the goal, or paid for with any extra toward next month. */
export const fundWords = (fund: ServerFund): { readonly paid: boolean; readonly line: string; readonly extra: string | null } => {
  if (fund.donated >= fund.goal) {
    const extra = fund.donated - fund.goal;
    return {
      paid: true,
      line: "This month's server is paid for. Thank you!",
      extra: extra >= 0.01 ? `+${dollars(extra)} toward next month` : null,
    };
  }
  return { paid: false, line: `${dollars(fund.donated)} of ${dollars(fund.goal)} this month — ${dollars(fund.goal - fund.donated)} short`, extra: null };
};

/** The month's name for "YYYY-MM". */
const monthName = (month: string): string => MONTHS[Number(month.slice(5, 7)) - 1] ?? "";

/** The painted heart of the Support panel (`public/ui/support/`). */
const fundHeart = (): HTMLImageElement => {
  const base = artUrl(`${import.meta.env.BASE_URL}ui/support/heart`);
  const image = posterPicture(`${base}-128.webp`, "nb-fund__heart");
  image.srcset = `${base}-128.webp 128w, ${base}-256.webp 256w`;
  image.sizes = "64px";
  return image;
};

/** The server fund: the heart, the month's bar and dollars, and the way to the Support panel. */
const fundPoster = (fund: ServerFund): PosterSpec => ({
  id: "server-fund",
  kind: "fund",
  title: "Server fund",
  build: (ctx) => {
    const words = fundWords(fund);
    const body = posterBody(`nb-fund${words.paid ? " nb-fund--paid" : ""}`);
    const month = monthName(fund.month);
    body.append(posterHead("Server fund", month ? `${month}'s server bill` : undefined));
    const figure = el("div", "nb-fund__figure");
    const amounts = el("p", "nb-fund__amounts");
    amounts.append(el("span", "nb-fund__donated", dollars(fund.donated)), el("span", "nb-fund__goal", ` / ${dollars(fund.goal)}`));
    const bar = progressBar(fund.donated, fund.goal);
    bar.classList.add("nb-fund__bar");
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", `${dollars(fund.donated)} of ${dollars(fund.goal)}`);
    const side = el("div", "nb-fund__side");
    side.append(amounts, bar);
    figure.append(fundHeart(), side);
    body.append(figure, el("p", "nb-fund__line", words.line));
    if (words.extra) body.append(el("p", "nb-fund__extra", words.extra));
    const help = posterButton("Help keep the server running", () => openSupportPanel({ container: ctx.mounts.overlay.modal }));
    help.classList.add("nb-fund__help");
    body.append(help);
    return body;
  },
});

/* ── Announcements ─────────────────────────────────────────────────────── */

/** An announcement opened whole: its pictures, its text and its gift. */
const openAnnouncementBig = (ctx: BoardContext, id: number): void => {
  const current = (): Announcement | undefined => feed.list?.find((one) => one.id === id);
  const item = current();
  if (!item) return;
  openBigView({
    ctx,
    kind: "notice",
    title: item.title,
    art: null,
    content: () => {
      const box = el("div", "nb-big__card announcement-dialog nb-notice-big");
      const now = current() ?? item;
      box.append(el("h3", "nb-big__title", now.title));
      const gift = giftRow(ctx, now);
      // A gift leads with its picture and amounts; the words follow.
      if (gift && now.imageIds.length === 0) box.append(noticeArt(now), gift);
      box.append(announcementContent(now.body, now.imageIds.map(announcementImageUrl)));
      if (gift && now.imageIds.length > 0) box.append(gift);
      return box;
    },
  });
};

/** The template picture of an announcement without one: a gift box, or a sealed letter from the team. */
const noticeArt = (item: Announcement): HTMLElement => {
  const gift = giftOf(item);
  const art = el("div", `nb-notice__art nb-notice__art--${gift ? "gift" : "letter"}`);
  const icon = gameIcon(gift ? "gift" : "mail", { size: 32, decorative: true, className: "nb-notice__icon" });
  icon.sizes = "96px";
  art.append(icon);
  if (!gift) art.append(el("span", "nb-notice__seal"));
  return art;
};

/** The words for the card, all in one run so two lines are two lines; the links work in the big view. */
const cardWords = (body: string): string => paragraphsOf(body).map((lines) => lines.join(" ")).join(" ");

/** Shows `more` only while `text` really is cut off: measured, and again whenever its size changes. */
const showWhenCut = (text: HTMLElement, more: HTMLElement): void => {
  const measure = (): void => {
    more.hidden = text.scrollHeight <= text.clientHeight + 1;
  };
  if (typeof ResizeObserver === "undefined") requestAnimationFrame(measure);
  else new ResizeObserver(measure).observe(text);
  // The game's letters may come after the card, and wrap differently in the same box.
  void document.fonts?.ready.then(measure);
};

const announcementPoster = (item: Announcement, index: number): PosterSpec => {
  const gift = giftOf(item);
  const picture = item.imageIds[0];
  return {
    id: `news-${item.id}`,
    kind: gift ? "gift" : "notice",
    title: item.title,
    size: index === 0 && picture !== undefined ? "wide" : "normal",
    newKey: `news:${item.id}`,
    build: (ctx) => {
      noteSeen(item);
      const body = posterBody(`nb-notice${picture !== undefined ? " nb-notice--picture" : ""}`);
      // The whole card opens it, but for Claim.
      body.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest(".announcement-gift__claim")) return;
        openAnnouncementBig(ctx, item.id);
      });
      const head = posterHead(item.title, "From the team");
      // The title is a button too, for a keyboard: its press is the card's.
      const title = el("button", "nb-notice__open", item.title);
      title.type = "button";
      head.querySelector(".nb-poster__title")?.replaceChildren(title);
      const art = picture !== undefined ? posterPicture(announcementImageUrl(picture), "nb-notice__photo") : noticeArt(item);
      const text = el("p", "nb-notice__text", cardWords(item.body));
      const more = el("button", "nb-notice__more", "Read more");
      more.type = "button";
      more.hidden = true;
      showWhenCut(text, more);
      body.append(head, art, text, more);
      const row = giftRow(ctx, item);
      if (row) body.append(row);
      return body;
    },
  };
};

/** While the list loads (first time only) or could not be read. */
const statusPoster = (ctx: BoardContext): PosterSpec => ({
  id: "news-status",
  kind: "note",
  title: "From the team",
  build: () => {
    const body = posterBody();
    body.append(posterHead("From the team"));
    if (feed.failed) {
      body.append(
        el("p", "nb-poster__line", "Could not load the news."),
        posterButton("Try again", () => load(ctx)),
      );
    } else body.append(el("p", "nb-poster__line", "Loading…"));
    return body;
  },
});

/* ── The tab ───────────────────────────────────────────────────────────── */

const follow = (ctx: BoardContext): void => {
  if (followed.has(ctx)) return;
  followed.add(ctx);
  stopGifts?.();
  boardCtx = ctx;
  feed = emptyFeed();
  stopGifts = onGiftClaimed(() => load(ctx));
  // A release this device has seen already (its pop-up, before the board) is not NEW.
  const release = latestRelease();
  if (release && localSeen() === release.version) queueMicrotask(() => ctx.markSeen([releaseKey(release)]));
  load(ctx);
};

const showingNews = (ctx: BoardContext): boolean => ctx.mounts.overlay.modal.querySelector('.nb[data-tab="news"]') !== null;

/** Every poster of the tab, in order. */
export const newsPosters = (
  list: readonly Announcement[] | null,
  failed: boolean,
  releases: readonly ChangelogRelease[] = CHANGELOG,
  fund: ServerFund | null = null,
): PosterSpec[] => {
  const posters: PosterSpec[] = [];
  const [latest, ...past] = releases;
  // A gift still to claim goes first, where it cannot be missed (astra stand-in, 14 Dec 2026).
  const waiting = (item: Announcement): boolean => giftOf(item) !== null && item.claimed !== true;
  const items = list ?? [];
  items.filter(waiting).forEach((item) => posters.push(announcementPoster(item, 1)));
  if (latest) posters.push(buglePoster(latest, true));
  if (fund && fund.goal > 0) posters.push(fundPoster(fund));
  items.filter((item) => !waiting(item)).forEach((item, index) => posters.push(announcementPoster(item, index)));
  if (!list && failed && boardCtx) posters.push(statusPoster(boardCtx));
  past.slice(0, PAST_BUGLES).forEach((release) => posters.push(buglePoster(release, false)));
  const older = olderPoster(past.slice(PAST_BUGLES));
  if (older) posters.push(older);
  return posters;
};

export const newsTab: BoardTab = {
  id: "news",
  label: "News",
  icon: "mail",
  takesOver: ["whatsNew", "announcements"],
  emptyLine: "No news right now.",
  posters: (ctx) => {
    follow(ctx);
    if (boardCtx === ctx && showingNews(ctx) && Date.now() - feed.readAt > NEWS_FRESH_MS) load(ctx);
    return newsPosters(feed.list, feed.failed, CHANGELOG, feed.fund);
  },
};

/** Puts the real News tab on the board (in place of the placeholder). */
export const registerNewsTab = (): void => registerBoardTab(newsTab);

/** Forgets the feed, for tests and when the yard goes. */
export const resetNewsTab = (): void => {
  stopGifts?.();
  stopGifts = null;
  boardCtx = null;
  feed = emptyFeed();
  dismissedHere.clear();
  releasesSeen.clear();
};
