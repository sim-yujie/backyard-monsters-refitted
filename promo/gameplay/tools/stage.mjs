// stage.mjs <layout> : writes a staged layout into yardtester's yards in trailer_gameplay_db ONLY.
// Layouts: orig | hook | climax | tl1..tl7 (timelapse stages) | inferno | inferno-orig
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer-gameplay/server/package.json");
const { Client } = require("pg");
const env = Object.fromEntries(fs.readFileSync("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer-gameplay/server/.env", "utf8").split("\n").filter(l => l.includes("=")).map(l => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, "")]; }));
const DB = "trailer_gameplay_db";
const RAW = new URL("../raw/db/", import.meta.url).pathname;
const orig = JSON.parse(fs.readFileSync(RAW + "yt-main-orig.json", "utf8"))[0];
const inf = JSON.parse(fs.readFileSync(RAW + "yt-inferno-orig.json", "utf8"))[0];
const TH = { X: -65, Y: -70 };
const cheb = (b) => Math.max(Math.abs(b.X - TH.X), Math.abs(b.Y - TH.Y));
const DEF = new Set([21, 25, 23, 115, 20, 118, 22]);
// The extra fort rows south-west of the walls (ids 9001-9014: four Cannon Towers, a Sniper, a Laser and four Silos, all with
// spikes, at X -240..180, Y 500..600) are not part of the yard's design: the owner asked for them gone (11 Dec), so no layout has them.
const SOUTH_EXTRA = (b) => Number(b.id) >= 9000;
const filter = (fn, map = (b) => b) => Object.fromEntries(Object.entries(orig.buildingdata).filter(([, b]) => b.t !== 27 && !SOUTH_EXTRA(b) && fn(b)).map(([k, b]) => [k, map({ ...b })]));
const capL = (cap) => (b) => { if (b.t === 14) return b; const l = b.l ?? 1; if (l > cap) b.l = cap; if (b.fort && cap < 6) delete b.fort; return b; };
const L = {};
L.orig = () => ({ bd: filter(() => true), th: orig.thlevel });
// Hook: a walled-in Town Hall with its Teslas, Snipers and Aerial Defense close by, open grass round it to drop on.
L.hook = () => ({ bd: filter((b) => b.t === 14 || b.t === 19 || (cheb(b) <= 240 && (b.t === 17 || DEF.has(b.t) || b.t === 6 || b.t === 24 || b.t === 117)) || cheb(b) >= 640), th: 10 });
// Timelapse: the same yard growing outward from the Town Hall, levels rising with it.
const ECO = new Set([1, 2, 3, 4, 13, 15, 6, 16, 12, 9, 26, 8, 116]);
const DEFA = new Set([21, 20]);
const DEFB = new Set([25]);
const DEFC = new Set([23, 115, 24, 117]);
const DEFD = new Set([22, 118]);
// [TH level, level cap, radius for economy, radius for walls, defence sets allowed]
const TL = [
  [2, 1, 260, -1, []],
  [3, 1, 330, 200, [DEFA]],
  [5, 2, 420, 330, [DEFA, DEFB]],
  [7, 3, 520, 420, [DEFA, DEFB, DEFC]],
  [8, 4, 650, 520, [DEFA, DEFB, DEFC, DEFD]],
  [9, 5, 9999, 9999, [DEFA, DEFB, DEFC, DEFD]],
  [10, 99, 9999, 9999, null],
];
TL.forEach(([thl, cap, rE, rW, defs], i) => {
  L["tl" + (i + 1)] = () => ({
    bd: filter((b) => {
      if (b.t === 14) return true;
      if (b.t === 132 || b.t === 129) return false;
      if (defs === null) return true;
      const d = cheb(b);
      if (b.t === 17) return d <= rW;
      if (defs.some((set) => set.has(b.t))) return d <= Math.max(rW + 60, rE * 0.8);
      if ([...DEFA, ...DEFB, ...DEFC, ...DEFD].includes(b.t)) return false;
      return d <= rE;
    }, (b) => { b = capL(cap)(b); if (b.t === 14) b.l = thl; if (cap < 99) delete b.fort; return b; }),
    th: thl,
  });
});
// Climax: the full yard with its four Monster Bunkers stocked with defenders.
L.climax = () => {
  const bd = filter((b) => b.t !== 132 && b.t !== 129);
  for (const b of Object.values(bd)) { if (b.t === 22) { b.l = 5; b.m = { C12: 1, C11: 3, C8: 4, C5: 2 }; } if (b.t === 19) b.l = 7; }
  return { bd, th: 10 };
};
// Solo: the full yard with empty bunkers and no Black Spurtz Cannons (t137, they keep spawning Spurtz), so one
// champion's abilities read without a crowd of one-blow defenders round him (Twin Bite needs a target that survives a blow).
L.solo = () => {
  const bd = filter((b) => b.t !== 132 && b.t !== 129 && b.t !== 137);
  for (const b of Object.values(bd)) { if (b.t === 22) { b.l = 5; b.m = {}; } if (b.t === 19) b.l = 7; }
  return { bd, th: 10 };
};
const c = new Client({ host: "localhost", port: 5432, user: env.DB_USER, password: env.DB_PASSWORD, database: DB });
await c.connect();
const which = process.argv[2];
if (which.startsWith("inferno")) {
  const bd = JSON.parse(JSON.stringify(inf.buildingdata));
  if (which === "inferno") {
    let id = 900;
    for (const [t, X, Y] of [[132, -250, 120], [129, 60, 300], [132, 200, -250], [129, -300, -200], [132, 280, 100]]) bd[String(id)] = { id, t, X, Y, l: 6 }, id++;
  }
  await c.query("update bym.save set buildingdata=$1, buildinghealthdata='{}'::jsonb where basesaveid=3401", [bd]);
} else {
  const { bd, th } = L[which]();
  await c.query("update bym.save set buildingdata=$1, thlevel=$2, buildinghealthdata='{}'::jsonb, protected=0, damage=0, destroyed=0 where basesaveid=2503", [bd, th]);
  console.log(which, Object.keys(bd).length, "buildings");
}
await c.end();
