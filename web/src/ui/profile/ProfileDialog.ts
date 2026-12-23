import * as profileApi from "@/api/profile";
import type { Profile } from "@/api/profile";
import { recordOwnProfile } from "@/api/ownPhoto";
import { formatAmount } from "@/ui/format";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import {
  btn,
  el,
  messageOf,
  OwnProfileControls,
  SAVE_FAILED,
  type ProfileApi,
} from "./OwnProfileControls";
import { friendMarkOf } from "@/game/friends/friendMarks";
import { friendBadge } from "@/ui/friends/friendBadge";
import { cardPlayerOf, playerCard } from "@/ui/card/playerCard";
import { openYourCard, type BannersApi, type CardChange, type YourCardTab } from "@/ui/card/YourCardWindow";
import { giveFame, type FameGiven } from "@/api/fame";
import { giveFameButton } from "@/ui/fame/GiveFameWindow";
import { pictureFrame } from "./pictureFrame";
import { showcasePlate } from "@/ui/card/showcase";
import type { TitlesApi } from "./titles";
import "./profile.css";
import "./profile-kit.css";

/**
 * A player's profile (owner, beta 7): their photo (or their critter when
 * there is none, or while it is hidden), name, a short bio and stats worked
 * out by the server, shown as icons with numbers.
 *
 * Empire points are the leaderboard's score: the main yard's points plus
 * every outpost's (beta 8), shown as one number.
 *
 * On the player's own profile the bio is a text box with a Save button, and
 * "New photo" opens the crop step (from level 10, once a day). On someone
 * else's, a photo has a small "Report" button: three players' reports hide it
 * until the game team looks (server `services/profile/profiles.ts`).
 *
 * The account menu no longer has a "Profile" item (owner, 13 Nov 2026): the
 * player edits their own in Settings > Account (`OwnProfileSection.ts`), whose
 * "Preview" opens this window `asOthers`, showing their profile the way other
 * players see it. Their own name tapped elsewhere still opens the editor here.
 *
 * Beta 12 (owner 18 Dec 2026): the head is the player's CARD (`ui/card/`):
 * banner, portrait, big name, title in its rarity's colour, level and
 * alliance. On the player's own profile the card is a button that opens
 * "Your card" (title and banner). The window wears the junkyard kit
 * (`win-profile`, profile-kit.css).
 *
 * Beta 13 (owner 22 Dec 2026): someone else's profile has "Give fame" on the
 * wooden board at its foot (`ui/fame/GiveFameWindow.ts`), greyed with the
 * reason on it when it cannot be given now; the card shows their total.
 *
 * Under the card the medals they pinned (`ui/card/showcase.ts`): nothing for a
 * visitor when there are none, an invitation on the player's own.
 */

export const LOAD_FAILED = "Could not load this profile. Try again in a moment.";
export const NO_BIO = "No bio yet.";
export const REPORTED = "Reported";
export const REPORT_ASK = "Report this photo?";
export { BIO_SAVED, PHOTO_HIDDEN, SAVE_FAILED, photoNote, type ProfileApi } from "./OwnProfileControls";

export interface ProfileOptions {
  readonly container: HTMLElement;
  readonly userid: number;
  readonly api?: ProfileApi;
  readonly onClose?: () => void;
  /** The player's own profile drawn as other players see it: no editor (Settings' "Preview"). */
  readonly asOthers?: boolean;
  /** "Your card"'s server calls; the real ones by default. */
  readonly titlesApi?: TitlesApi;
  readonly bannersApi?: BannersApi;
  /** The Give fame call; the server's by default. */
  readonly giveFame?: typeof giveFame;
}

/** "Mar 2026". */
export const joinedText = (iso: string | null): string | null => {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
};

export { pictureFrame, pictureOf } from "./pictureFrame";

/** One stat: an icon and a short value, the word in its tooltip. */
const stat = (name: string, art: Element, value: string): HTMLElement => {
  const item = el("li", `profile__stat profile__stat--${name.toLowerCase().replace(/\s+/g, "-")}`);
  item.title = name;
  item.setAttribute("aria-label", `${name}: ${value}`);
  const holder = el("span", "profile__stat-icon");
  holder.setAttribute("aria-hidden", "true");
  holder.append(art);
  item.append(holder, el("span", "profile__stat-value", value));
  return item;
};

/** A stat's painted icon (`gameIcon`), at the 24 px the stat row is laid out for. */
const statIcon = (name: GameIconName): HTMLImageElement => gameIcon(name, { size: 24, decorative: true });

/** `inHead`: the card shows the level and alliance, so the row leaves them out. */
export const statsList = (profile: Profile, inHead = false): HTMLElement => {
  const { stats } = profile;
  const list = el("ul", "profile__stats");
  if (!inHead) list.append(stat("Level", statIcon("levelup"), String(stats.level)));
  if (stats.townHall > 0) list.append(stat("Town Hall", statIcon("townhall"), String(stats.townHall)));
  // The leaderboard's score (beta 8): the main yard's points plus the outposts'.
  const empirePoints = stats.empirePoints + (stats.outpostPoints ?? 0);
  list.append(stat("Empire points", statIcon("empire"), formatAmount(empirePoints)));
  // No achievements count here (owner, 19 Nov): the Achievements window shows it.
  list.append(stat("Friends", statIcon("friends"), formatAmount(stats.friends)));
  const joined = joinedText(stats.joined);
  if (joined) list.append(stat("Joined", statIcon("time"), joined));
  if (stats.alliance && !inHead) list.append(stat("Alliance", statIcon("alliance"), stats.alliance));
  return list;
};

/** The profile window. */
export class ProfileDialog {
  readonly popup: Popup;
  private readonly api: ProfileApi;
  private readonly userid: number;
  private readonly asOthers: boolean;
  private readonly container: HTMLElement;
  private readonly titlesApi: TitlesApi | undefined;
  private readonly bannersApi: BannersApi | undefined;
  /** The title, banner and showcase picked in "Your card" from this window, over the profile's (a bio save redraws). */
  private picked: CardChange | null = null;
  /** The photo buttons and bio box on the player's own profile. */
  private readonly own: OwnProfileControls;
  private readonly giveFame: typeof giveFame;
  /** The board under the body with "Give fame"; empty on the player's own profile. */
  private readonly foot = el("div", "profile__foot");
  /** A report on its way: one at a time. */
  private busy = false;

  constructor(options: ProfileOptions) {
    this.api = options.api ?? profileApi;
    this.userid = options.userid;
    this.asOthers = options.asOthers ?? false;
    this.container = options.container;
    this.titlesApi = options.titlesApi;
    this.bannersApi = options.bannersApi;
    this.giveFame = options.giveFame ?? giveFame;
    this.own = new OwnProfileControls({
      api: this.api,
      host: { show: (profile) => this.show(profile), showCrop: (step) => this.popup.setContent(step) },
    });
    this.popup = new Popup({
      title: "Profile",
      className: "profile-popup kit win-profile",
      ...(options.onClose && { onClose: options.onClose }),
    });
    this.popup.setContent(el("p", "profile__status", "Loading…")).mount(options.container);
    this.foot.hidden = true;
    this.popup.element.append(this.foot);
  }

  async load(): Promise<void> {
    try {
      this.show(await this.api.fetchProfile(this.userid));
    } catch (caught) {
      this.popup.setContent(el("p", "profile__status profile__status--error", messageOf(caught, LOAD_FAILED)));
    }
  }

  /** Draws `profile` as the window's content. */
  show(profile: Profile): void {
    const shown = this.picked ? { ...profile, ...this.picked } : profile;
    // The account badge shows the player's own photo and card; tell it what these are now.
    if (profile.own) recordOwnProfile(shown);
    const body = el("div", "profile");
    body.dataset["userid"] = String(profile.userid);
    const editing = profile.own && !this.asOthers;
    // A friend's profile wears the friend marker before the name (beta 7).
    const badge = profile.own ? null : friendBadge(friendMarkOf(profile.userid), 24, "profile__friend");
    const card = playerCard(cardPlayerOf(shown), {
      size: "full",
      portrait: pictureFrame(profile),
      badge,
      own: editing,
      ...(editing && { onOpen: () => this.openCard(shown) }),
    });
    const plate = showcasePlate(shown.showcase ?? [], editing ? () => this.openCard(shown, "showcase") : undefined);
    body.append(card, ...(plate ? [plate] : []), statsList(profile, true));
    this.finish(body, profile);
  }

  /** "Your card", from the player's own card; a change redraws this window's card. */
  private openCard(profile: Profile, tab?: YourCardTab): void {
    openYourCard({
      container: this.container,
      userid: profile.userid,
      profile,
      ...(tab && { tab }),
      ...(this.titlesApi && { titlesApi: this.titlesApi }),
      ...(this.bannersApi && { bannersApi: this.bannersApi }),
      onChanged: (change) => {
        this.picked = change;
        this.show(profile);
      },
    });
  }

  /** The bio (or its editor), the photo buttons and Report, then the body goes in. */
  private finish(body: HTMLElement, profile: Profile): void {
    const editing = profile.own && !this.asOthers;
    if (editing) {
      const { photo, bio } = this.own.parts(profile);
      body.append(photo, bio);
    } else {
      if (profile.bio) body.append(el("p", "profile__bio", profile.bio));
      else body.append(el("p", "profile__bio profile__bio--empty", NO_BIO));
      // Nobody reports their own photo, even in the preview.
      // Beside "Give fame" on the board when there is one, else under the bio.
      if (reportable(profile) && !hasFoot(profile)) body.append(this.reportRow(profile));
    }
    this.popup.setContent(body);
    this.drawFoot(profile);
  }

  private drawFoot(profile: Profile): void {
    this.foot.hidden = !hasFoot(profile);
    if (!profile.giveFame || this.foot.hidden) return this.foot.replaceChildren();
    const give = profile.giveFame;
    this.foot.replaceChildren(
      ...(reportable(profile) ? [this.reportRow(profile)] : []),
      giveFameButton({
        container: this.container,
        to: { userid: profile.userid, username: profile.username },
        give,
        send: this.giveFame,
        onGiven: (done) => this.famed(profile, done),
        onRefused: (now) => this.show({ ...profile, giveFame: now }),
      }),
    );
  }

  /** The new total on the card, and why it cannot be given again yet on the button. */
  private famed(profile: Profile, done: FameGiven): void {
    this.show({ ...profile, stats: { ...profile.stats, fame: done.fame }, giveFame: done.giveFame });
    this.popup.element.querySelector(".pcard__fame")?.classList.add("pcard__fame--new");
  }

  private reportRow(profile: Profile): HTMLElement {
    const row = el("div", "profile__report");
    const done = (): void => {
      const mark = el("span", "profile__reported", REPORTED);
      row.replaceChildren(mark);
    };
    if (profile.reported) {
      done();
      return row;
    }
    const ask = (): void => {
      // The question sits on its own line above the two plates, and a failed
      // report shows its message in that same line, so the row keeps one
      // height (see .profile__report) and the plates never wrap.
      const words = el("span", "profile__note profile__report-ask", REPORT_ASK);
      const yes = btn("btn--primary profile__report-yes", "Report", () => {
        if (this.busy) return;
        this.busy = true;
        yes.disabled = true;
        words.textContent = REPORT_ASK;
        words.classList.remove("profile__note--error");
        void this.api
          .reportPhoto(profile.userid)
          .then(done)
          .catch((caught: unknown) => {
            words.textContent = messageOf(caught, SAVE_FAILED);
            words.title = words.textContent; // a long message ends in "…" on one line
            words.classList.add("profile__note--error");
            yes.disabled = false;
          })
          .finally(() => {
            this.busy = false;
          });
      });
      const no = btn("btn--outline profile__report-no", "Cancel", () => row.replaceChildren(open));
      row.replaceChildren(words, yes, no);
      yes.focus();
    };
    const open = btn("btn--ghost profile__report-open", "⚑ Report", ask);
    open.title = "Report inappropriate image";
    open.setAttribute("aria-label", "Report inappropriate image");
    row.append(open);
    return row;
  }
}

/** Someone else's own photo can be reported. */
const reportable = (profile: Profile): boolean => !profile.own && profile.photoVersion !== null;

/** "Give fame", or why not now; not for someone who can never get it (a block, a gone account). */
const hasFoot = (profile: Profile): boolean => {
  const give = profile.own ? null : (profile.giveFame ?? null);
  return give !== null && (give.can || !["self", "notFound", "unavailable"].includes(give.reason));
};

/** Opens `userid`'s profile in `container` (the modal layer). */
export const openProfile = (options: ProfileOptions): ProfileDialog => {
  const dialog = new ProfileDialog(options);
  void dialog.load();
  return dialog;
};
