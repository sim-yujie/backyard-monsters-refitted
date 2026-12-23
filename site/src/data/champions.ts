// Site-local copy of championStories.ts (G7 for the player's Krampus) and
// CHAMPION_ABILITIES in crystals.ts, in crystal unlock order.
export const champions = [
  {
    slug: "gorgo",
    name: "Gorgo",
    angle: 315,
    role: "Send Gorgo in first to take the hits while your other monsters close in.",
    get: "Choose Gorgo in an empty Champion Cage.",
    story:
      "Sailors who cross the Bermuda Triangle still tell of the night every compass on board pointed at a small island that was on no map. They rowed ashore and found a giant ape sitting on its black rocks, as if he had been waiting for them. Cannonballs bounced off his chest, and lightning struck him twice without making him blink. The sailors believe he was guarding something buried under that island, and that he never let anything get past him. When Gorgo walks into battle now, he fights the same way: in front, taking every blow, refusing to fall.",
    skills: [
      {
        id: "stone-skin",
        name: "Stone Skin",
        line: "Under half health he turns to stone and takes far less damage.",
      },
      { id: "chest-pound", name: "Chest Pound", line: "Towers near him shoot only him; attackers turn on him." },
      {
        id: "ground-slam",
        name: "Ground Slam",
        line: "Every 4th blow stuns towers and monsters near him for 1 s.",
      },
    ],
  },
  {
    slug: "drull",
    name: "Drull",
    angle: 45,
    role: "Drull moves fast and hits hard, so he can tear through buildings in a raid.",
    get: "Choose Drull in an empty Champion Cage.",
    story:
      "Deep under a burning mountain, melted rock cooled into red glass as sharp as knives. In the middle of it lay an egg with two hearts beating inside. Drull hatched with two heads, and each head was born hungry: one to crush, the other to tear. As he grew, the red obsidian stuck to his skin and hardened into scales that no blade could cut. On the day both heads finally agreed on something, the mountain split open, and Drull walked out to find something worth destroying.",
    skills: [
      { id: "bloodthirst", name: "Bloodthirst", line: "Heals a little from the damage he deals." },
      { id: "twin-bite", name: "Twin Bite", line: "Every 3rd blow his second head bites too." },
      {
        id: "obsidian-hide",
        name: "Obsidian Hide",
        line: "Up to -15% damage taken. Immune to Burn, chill and frostbite.",
      },
    ],
  },
  {
    slug: "fomor",
    name: "Fomor",
    angle: 45,
    role: "Fomor flies above your monsters and gives nearby allies more armour and speed.",
    get: "Choose Fomor in an empty Champion Cage.",
    story:
      "In the northern isles there is a saying: when the birds go quiet, Fomor is flying. The Flying Frog of Death hunts above the fog, and the first sign of it is a croak like a dying man's last breath. Fishermen who hear it drag their boats ashore and bar their doors, because whatever it falls on is never seen again. The old islanders say Fomor never hunts alone: every beast that marches near it gets a hide like iron and the speed of a diving hawk. That is why, in the isles, people fear one winged shadow across the moon more than a whole army.",
    skills: [
      { id: "healing-mist", name: "Healing Mist", line: "Heals the hurt monsters around him; champions less." },
      { id: "bubble", name: "Bubble", line: "Shields the most hurt monster near him." },
      { id: "acid-spit", name: "Acid Spit", line: "Marks his target: every hit on it does more." },
    ],
  },
  {
    slug: "korath",
    name: "Korath",
    angle: 315,
    role: "Korath fights up close and can learn to shoot fireballs at flying monsters.",
    get: "Once you own an Inferno yard, choose Korath in an empty Champion Cage.",
    story:
      "The miners of the deep tell of a tunnel that went too far. They broke through into the magma pits of Inferno, and the heat that poured out of the hole had a heartbeat. Korath climbed out after it, a hill of stone with fire glowing through every crack. The miners ran, and the tunnel melted shut behind them as he passed. They say that when the ground shakes for no reason, it is Korath turning over in his sleep, and that his fiery core is still getting hotter.",
    skills: [
      { id: "burn", name: "Burn", line: "Sets foes on fire. Frost can't chill or frostbite Korath." },
      { id: "breath-of-fire", name: "Breath of Fire", line: "Shoots fireballs at flyers." },
      { id: "fists-of-doom", name: "Fists of Doom", line: "Every few swings a quake hits all around him." },
    ],
  },
  {
    slug: "krampus",
    name: "Krampus",
    angle: 45,
    role: "Krampus slows nearby enemy monsters and cuts how far towers can see.",
    get: "Clear the Ice Throne in your Frozen Wasteland by dealing at least 90% damage. You can claim Krampus once, at level 1. If your Cage is full, he waits in the Champion Chamber. If there’s no room, you keep your claim.",
    story:
      "High in the Austrian Alps, above the Gastein valley near Salzburg, there is a pass where the snow never melts, even in summer. Long ago a goat herder was lost there in a winter storm, and in spring the village found only his staff and a trail of black hoofprints going up the mountain. Every winter after that, something with horns and chains came down in the dark, and cattle froze solid wherever it passed. The villagers named it Krampus. The cold follows him into every fight: enemy monsters near him slow and shiver, and towers he strikes turn to ice.",
    skills: [
      { id: "frostbite", name: "Frostbite", line: "His blows leave frostbite and may freeze a tower solid." },
      { id: "ice-shards", name: "Ice Shards", line: "Throws ice shards at flyers that chill them." },
      {
        id: "blizzard-stomp",
        name: "Blizzard Stomp",
        line: "Every few blows a stomp hits and slows towers near him.",
      },
    ],
  },
] as const;

export type Champion = (typeof champions)[number];
