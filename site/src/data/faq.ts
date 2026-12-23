import { SITE } from "../config";

// The visible answers and FAQPage structured data share the same text.
export const faq: { q: string; a: string }[] = [
  {
    q: "Can I play Backyard Monsters again?",
    a: "Yes. Sign up at play.bymrevamped.com with a username, email address and password. This is a fan remake.",
  },
  {
    q: "Can I get my old yard back?",
    a: "Everyone starts with a fresh yard. Accounts and yards from the Flash game don’t carry over.",
  },
  {
    q: "What costs money?",
    a: "Nothing in the game. You earn Shiny as you play. Donations help pay the bills and give no advantage in a fight.",
  },
  {
    q: "Do I need Flash or a download?",
    a: "No. Play in a modern browser on your computer, phone or tablet.",
  },
  {
    q: "Will I keep my yard after beta?",
    a: "We plan to keep your progress. A serious bug or lost data could force us to go back to an earlier save. We’ll announce it if that happens.",
  },
  {
    q: "What’s different from the original?",
    a: "Bob guides your first raid. You can save an army to hatch again, share your yard layout and pick a banner for your player card.",
  },
  {
    q: "Is this the official game?",
    a: "No. This is an unofficial fan project. Kixeye made the original Backyard Monsters and has no affiliation with this remake.",
  },
  {
    q: "Who makes it?",
    a: "One fan builds and runs Revamped. The server is based on Backyard Monsters Refitted, whose team restored the original game and wrote its server.",
  },
  ...(SITE.discordUrl
    ? [
        {
          q: "Where do I report bugs?",
          a: `Join our Discord at ${SITE.discordUrl.replace(/^https?:\/\//, "")}. Tell us what happened and add a picture if you can.`,
        },
      ]
    : []),
];
