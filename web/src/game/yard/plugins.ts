/**
 * Side-effect imports that register every own-yard plugin (issue #227,
 * `yardPlugins.ts`). One file per tutorial package under ./plugins/ so the
 * agents building them in parallel never edit the same file, and one each for
 * the Hatchery walk-out (#228), the achievement unlock pop-up (#204), wild
 * monster raids (#226), events (the Events button, "What's new"), Moloch's
 * cave (the Inferno, WP 1.10), "Korath unlocked" (Inferno WP 5.2), "Krampus
 * unlocked" (patch 11.10), the
 * login tip (beta 13), the owner's announcements, Flash's "Call the repairman!" window, the one-time "Slow internet?" suggestion,
 * and the Notice Board (beta 12: its button takes the Events button's spot).
 * Imported once by YardScene.ts.
 */
import "./plugins/achievements";
import "./plugins/announcements";
import "./plugins/discordLink";
import "./plugins/damageWindow";
import "./plugins/eventCoins";
import "./plugins/events";
import "./plugins/eventYards";
import "./plugins/frostChain";
import "./plugins/frozenRift";
import "./plugins/goals";
import "./plugins/guidedStart";
import "./plugins/hatchWalkOut";
import "./plugins/inferno";
import "./plugins/pit";
import "./plugins/korath";
import "./plugins/krampus";
import "./plugins/loginPrompt";
import "./plugins/noticeBoard";
import "./plugins/noticeBoardPosters";
import "./plugins/raid";
import "./plugins/resetClock";
import "./plugins/slowInternet";
import "./plugins/teamNotice";
import "./plugins/safeMode";
import "./plugins/tips";
import "./plugins/waves";
import "./plugins/weekend";
