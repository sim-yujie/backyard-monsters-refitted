import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { ApiError } from "@/api/http";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { hatchCost, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { batchReadyAt } from "./hatchProduction";
import { el } from "@/ui/dom";
import { formatAmount, formatCountdown } from "@/ui/format";
import { costAmounts } from "@/ui/resourceIcon";
import { attackWords } from "./seenAttacks";
import { gameIcon } from "@/ui/gameIcon";
import { boardContent } from "@/ui/leaderboard/LeaderboardDialog";
import { Popup } from "@/ui/Popup";
import { scrollFade } from "@/ui/scrollFade";
import "@/ui/styles/defences.css";
import "./panels.css";

const DAY = 86400;
type Panel = "standings" | "activity" | "clock";
const titles = { standings: "World standings",
  activity: "Battle activity", clock: "Practice time" };
const BOARD_READINGS = 72;
const nativePanels = new Set<Panel>(["standings", "activity"]);

const button = (label: string, click: () => void) => {
  const node = el("button", "btn btn--primary", label);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
};

/** A local avatar seed for the event alias, independent of the permanent account. */
function aliasSeed(alias: string): number {
  let hash = 0;
  for (const letter of alias) hash = (hash * 31 + letter.charCodeAt(0)) | 0;
  return -1 - (Math.abs(hash) % 1_000_000_000);
}

function avatarIds(standings: PracticeView["standings"]): Map<string, number> {
  return new Map([...standings]
    .sort((a, b) => a.alias.localeCompare(b.alias))
    .map(({ alias }, index) => [alias, -1 - index]));
}

function standingsContent(state: PracticeView, mode: string, results?: ReadonlyMap<string, string>): HTMLElement {
  const finished = state.now >= state.endsAt;
  if (mode === "shared" && finished && state.readings !== BOARD_READINGS) {
    return el("p", "leaderboard__status", "Final standings are being calculated.");
  }
  const ids = avatarIds(state.standings);
  const entries = state.standings.map((player, index) => ({
    userId: ids.get(player.alias) ?? aliasSeed(player.alias),
    rank: player.rank ?? index + 1,
    name: player.alias,
    pic: null,
    empirePoints: player.points,
    outposts: player.outposts,
  }));
  const ownIndex = state.standings.findIndex((row) => row.you);
  // Synthetic per-row identifiers keep tied players from being highlighted together.
  const content = boardContent({ error: 0, builtAt: state.now, top: entries, you: null, total: entries.length },
    entries[ownIndex]?.userId ?? null);
  const modeLine = content.querySelector(".leaderboard__intro");
  const label = state.readings
    ? `Average Empire Points · ${state.readings}/${BOARD_READINGS} hourly readings` : "Current Empire Points";
  modeLine?.classList.add("dm-standings__summary");
  modeLine?.replaceChildren(gameIcon("empire", { size: 24, decorative: true }), el("span", "", label));
  modeLine?.setAttribute("aria-label", label);
  if (finished && results) {
    const rows = content.querySelectorAll(".leaderboard__name");
    for (const [index, player] of state.standings.entries()) {
      const username = results.get(player.alias);
      if (username) rows[index]?.append(el("small", "dm-standings__username", username));
    }
  }
  if (mode === "shared" && finished) {
    if (state.standings.some((player) => player.you && player.rank === 1)) {
      content.append(el("p", "dm-standings__winner", "You earned the Dominion Champion title. Equip it on your player card."));
    }
    if (!results) {
      content.append(el("p", "leaderboard__status", "Open results from the Notice Board to see who played in your world."));
    }
  }
  return content;
}

/** Lines saved before attacks carried their own details. */
const ATTACKED = /^(.+) attacked your yard and left it at (\d+)% damage\.$/;

const timeAgo = (seconds: number): string => seconds < 60 ? "Just now" : `${formatCountdown(seconds)} ago`;

function activityContent(state: PracticeView, watch?: () => void): HTMLElement {
  const list = el("ul", "defences-list");
  list.setAttribute("aria-label", "Monster Dominion battle activity");
  const activity = [...state.log].sort((a, b) => b.at - a.at);
  const ids = avatarIds(state.standings);
  const replayIndex = watch ? activity.findIndex((line) => line.kind === "attacked" || ATTACKED.test(line.message)) : -1;
  if (watch && replayIndex < 0) {
    const row = el("li", "defences-row");
    row.append(el("strong", "defences-row__main", "Latest defence"), watchDefence(watch));
    list.append(row);
  }
  for (const [index, line] of activity.entries()) {
    const match = ATTACKED.exec(line.message);
    const alias = line.by ?? match?.[1];
    const row = el("li", "defences-row");
    const picture = el("span", "defences-row__picture");
    if (alias) {
      const face = el("img", "");
      showPlayerPicture(face, playerPicture(ids.get(alias) ?? aliasSeed(alias), null, null, "small"));
      face.alt = "";
      picture.append(face);
    } else {
      picture.append(gameIcon("report", { size: 24, decorative: true }));
    }
    const main = el("div", "defences-row__main");
    const head = el("div", "defences-row__head");
    const day = Math.max(1, Math.min(14, Math.floor((line.at - state.startsAt) / DAY) + 1));
    head.append(el("strong", "defences-row__name", alias ?? "Your world"), el("span", "defences-row__time", `Day ${day} · ${timeAgo(Math.max(0, state.now - line.at))}`));
    main.append(head);
    const facts = el("div", "defences-row__facts");
    if (line.kind) {
      const attacked = attackWords(line).slice((alias ?? "Another player").length + 1);
      facts.append(el("span", "", attacked.charAt(0).toUpperCase() + attacked.slice(1)));
      if (line.kind === "attacked") {
        facts.classList.add("dm-activity__facts");
        const damage = el("span", "dm-activity__damage");
        damage.append(gameIcon("yarddamage2", { size: 24, decorative: true }), `${formatAmount(line.damage ?? 0)}% damage`);
        const taken = line.loot && Object.values(line.loot).some(amount => amount > 0) ? costAmounts(line.loot) : null;
        const loot = el("span", "dm-activity__loot", taken ? "Lost " : "Nothing taken");
        if (taken) loot.append(taken);
        facts.append(damage, loot);
      }
    } else if (match) {
      facts.append(gameIcon("yarddamage2", { size: 24, decorative: true }),
        el("span", "", `Yard at ${match[2]}% damage`));
    } else {
      facts.textContent = line.message;
    }
    main.append(facts);
    row.append(picture, main);
    if (watch && index === replayIndex) row.append(watchDefence(watch));
    list.append(row);
  }
  if (!list.childElementCount) list.append(el("li", "defences-list__empty", "No activity yet."));
  return list;
}

function watchDefence(run: () => void): HTMLButtonElement {
  const watch = button("Watch defence", run);
  watch.classList.add("defences-row__watch");
  return watch;
}

export class Panels {
  private readonly dialog = el("dialog", "kit dm-window");
  private popup: Popup | null = null;
  private stopFade: (() => void) | undefined;
  private current: Panel | null = null;
  private waiting = false;
  private lastError = "";
  constructor(
    private readonly mode: "practice" | "shared" | "preparation",
    private readonly view: () => PracticeView,
    private readonly request: (action: PracticeAction) => Promise<PracticeView>,
    private readonly results?: ReadonlyMap<string, string>,
    private readonly onReplay?: () => void,
    private readonly now = () => view().now,
  ) {
    this.dialog.addEventListener("cancel", event => { event.preventDefault(); this.close(); });
    this.dialog.addEventListener("keydown", event => event.stopPropagation());
  }

  get holdRefresh() {
    return this.waiting || this.current === "clock";
  }
  close = () => {
    this.current = null;
    this.popup?.close();
    this.popup = null;
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
  };

  show = (panel: Panel) => {
    if (this.view().preparing) return;
    if (panel === "clock" && this.mode !== "practice") return;
    if (this.current !== panel) this.close();
    this.current = panel;
    this.lastError = "";
    this.render();
    if (!nativePanels.has(panel) && !this.dialog.open) {
      document.body.append(this.dialog);
      this.dialog.showModal();
    }
  };

  private command = async (action: PracticeAction) => {
    if (this.waiting) return;
    this.waiting = true;
    this.dialog.inert = true;
    this.lastError = "";
    try {
      await this.request(action);
      if (action.kind === "reset" || action.kind === "advance") this.close();
    } catch (err) {
      this.lastError = err instanceof ApiError ? err.message : "Could not save your command. Please try again.";
    } finally {
      this.waiting = this.dialog.inert = false;
      this.render();
    }
  };

  render() {
    const state = this.view();
    const sheet = this.current;
    if (!sheet) return;
    if (sheet === "standings" || sheet === "activity") {
      this.renderNative(sheet, state);
      return;
    }
    const card = this.dialog;
    const title = titles[sheet];
    card.setAttribute("aria-label", title);
    const header = el("header", "dp-sheet__heading");
    header.append(el("h2", "", title), button("Close", this.close));
    card.replaceChildren(header);
    const current = this.now();
    const remaining = state.endsAt - current;
    const untilTomorrow = Math.max(1, state.startsAt + state.day * DAY - current);
    card.append(el("p", "dp-muted", "Advance practice time to finish hatching and let your opponents act."),
      el("p", "dp-clock", `Day ${state.day} / 14 · ${formatCountdown(remaining)} left`));
    const buttons = el("div", "dp-actions");
    if (remaining > 0) {
      if (state.yard?.mine && !state.army.queue.length) {
        const starter = button("Hatch 7 D.A.V.E.", () => void this.command({ kind: "hatch", id: "C12", count: 7 }));
        starter.disabled = state.resources.r4 < 7 * (hatchCost("C12", maxTrainingLevel("C12")) ?? 0);
        buttons.append(starter);
      }
      const next = Math.min(...state.army.queue.filter(q => q.readyAt > current).map(q => q.readyAt));
      const all = batchReadyAt(state);
      for (const at of [next, ...(all && all > next ? [all] : [])]) {
        if (at > state.endsAt || at - current > DAY) continue;
        const label = at === next ? "Next hatch" : "Full batch";
        buttons.append(button(label + " · " + formatCountdown(at - current), () => {
          void this.command({ kind: "advance", seconds: Math.max(1, at - this.now()) });
        }));
      }
      for (const [label, seconds] of [["+5 min", 300], ["+1 hour", 3600],
        [state.day === 1 ? "Start Day 2" : "Next day", untilTomorrow]] as const) {
        buttons.append(button(label, () => void this.command({ kind: "advance", seconds: Math.min(seconds, remaining, DAY) })));
      }
    }
    buttons.append(button("Reset practice…", () => {
      buttons.replaceChildren(el("p", "", "Discard this practice game and return to yard preparation?"),
        button("Keep playing", this.close), button("Reset practice", () => void this.command({ kind: "reset", prepare: true })));
    }));
    card.append(buttons);
    if (this.lastError) card.prepend(el("p", "dm-error", this.lastError));
  }

  private renderNative(panel: "standings" | "activity", state: PracticeView): void {
    const board = panel === "standings";
    const title = board && state.now >= state.endsAt ? "Final standings" : titles[panel];
    const replay = state.lastBattle;
    const onReplay = this.onReplay;
    const watch = replay?.yard.mine && onReplay ? () => {
      this.close();
      onReplay();
    } : undefined;
    const content = board ? standingsContent(state, this.mode, this.results) : activityContent(state, watch);
    if (!this.popup) {
      const popup = new Popup({
        title,
        className: board ? "leaderboard-popup kit win-leaderboard" : "dm-defences-popup defences-screen kit win-defences",
        onClose: () => {
          this.stopFade?.();
          this.stopFade = undefined;
          this.popup = null;
          this.current = null;
        },
      }).setContent(content);
      popup.backdrop.classList.add("dm-native-backdrop");
      this.popup = popup.mount(document.body);
      this.fadeNativeContent(board, content);
      return;
    }
    const scroll = board ? this.popup.body : this.popup.body.querySelector(".defences-list");
    const top = scroll?.scrollTop ?? 0;
    const restoreWatch = !board && this.popup.element.contains(document.activeElement) &&
      document.activeElement?.classList.contains("defences-row__watch");
    this.popup.setTitle(title).setContent(content);
    if (board) this.popup.body.scrollTop = top;
    else content.scrollTop = top;
    if (restoreWatch) content.querySelector<HTMLButtonElement>(".defences-row__watch")?.focus({ preventScroll: true });
    this.fadeNativeContent(board, content);
  }

  private fadeNativeContent(board: boolean, content: HTMLElement): void {
    this.stopFade?.();
    this.stopFade = this.popup && board ? scrollFade(this.popup.body, content) : scrollFade(content);
  }
}
