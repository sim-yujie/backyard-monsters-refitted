// seed_empire.ts : fills the land round yardtester's home in trailer_gameplay_db ONLY with other players and outposts,
// for the "Build Your Empire" map shot (owner, 11 Dec). Never run it against any other database.
//   cd server && DB_NAME=trailer_gameplay_db REDIS_URL=redis://localhost:6379/12 bun ../promo/gameplay/tools/seed_empire.ts [players] [ytOutposts]
// - Takes seeded test players (made by db:seed:mr2 in the other, unused world, with their generated yards), renames
//   them to made-up game-like names (no picture), and moves their home cell into yardtester's world near his home.
// - Gives each 1-4 outposts next to their home (cell + outpost save cloned from one of yardtester's outposts).
// - Gives yardtester extra outposts round his home: his "empire".
// - Renames the few other test accounts already in that world (e.g. zz_tut_*) to made-up names too.
import { Client } from "pg";
import fs from "node:fs";
import { generateNoise, getTerrainHeight } from "../../../server/src/services/maproom/v2/generateMap.ts";
import { generateBaseId } from "../../../server/src/utils/generateBaseId.ts";

if (process.env.DB_NAME !== "trailer_gameplay_db") throw new Error("set DB_NAME=trailer_gameplay_db");
const env = Object.fromEntries(fs.readFileSync(new URL("../../../server/.env", import.meta.url), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, "")]; }));
const c = new Client({ host: "localhost", port: 5432, user: env.DB_USER, password: env.DB_PASSWORD, database: "trailer_gameplay_db" });
await c.connect();
const NPLAYERS = Number(process.argv[2] ?? 150), NYT = Number(process.argv[3] ?? 50);
const YT = 2503, HOME = [239, 208];
let seed = 20261211;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const A = ["Goo", "Twig", "Pebble", "Putty", "Mossy", "Brainy", "Zorp", "Grub", "Fizzle", "Snaggle", "Bolt", "Gloop", "Crumb", "Wobble", "Spud", "Grumble", "Slime", "Chomp", "Sprocket", "Mudge", "Boing", "Fang", "Ooze", "Rumble", "Squish", "Blinky", "Noodle", "Tater", "Krunch", "Ziggy"];
const B = ["Lord", "King", "Boss", "Muncher", "Gobbler", "Smasher", "Baron", "Queen", "Wizard", "Raider", "Keeper", "Digger", "Flinger", "Stomper", "Chief", "Pirate", "Knight", "Ranger", "Hoarder", "Brawler"];
const used = new Set<string>();
const name = () => { for (;;) { const n = pick(A) + pick(B) + (rnd() < 0.45 ? String(Math.floor(rnd() * 99) + 1) : ""); if (!used.has(n)) { used.add(n); return n; } } };

const ytSave = (await c.query("select worldid from bym.save where basesaveid=2503")).rows[0];
const WORLD: string = ytSave.worldid;
const noise = generateNoise(WORLD);
const land = (x: number, y: number) => getTerrainHeight(noise, x, y) > 99;
const taken = new Set((await c.query("select x,y from bym.world_map_cell where world_id=$1", [WORLD])).rows.map((r) => `${r.x},${r.y}`));
const free = (x: number, y: number) => x > 0 && y > 0 && x < 800 && y < 800 && land(x, y) && !taken.has(`${x},${y}`);
// Columns of bym.save to copy when cloning an outpost save.
const cols = (await c.query("select column_name from information_schema.columns where table_schema='bym' and table_name='save' and column_name<>'basesaveid' order by ordinal_position")).rows.map((r) => r.column_name as string);
const TEMPLATE = (await c.query("select basesaveid from bym.save where userid=$1 and type='outpost' order by basesaveid limit 1", [YT])).rows[0].basesaveid;
const OVERRIDE = ["baseid", "userid", "saveuserid", "homebaseid", "cell_cellid", "worldid"];
const keep = cols.filter((k) => !OVERRIDE.includes(k)).map((k) => `"${k}"`).join(",");
async function addOutpost(uid: number, homebaseid: string, x: number, y: number) {
  const baseid = generateBaseId(WORLD, x, y);
  const cell = (await c.query("insert into bym.world_map_cell (baseid,map_version,uid,x,y,base_type,world_id) values ($1,2,$2,$3,$4,3,$5) returning cellid", [baseid, uid, x, y, WORLD])).rows[0].cellid;
  await c.query(`insert into bym.save (${keep},baseid,userid,saveuserid,homebaseid,cell_cellid,worldid) select ${keep},$1,$2,$2,$3,$4,$5 from bym.save where basesaveid=$6`, [baseid, uid, homebaseid, cell, WORLD, TEMPLATE]);
  await c.query("update bym.save set outposts = coalesce(outposts,'[]'::jsonb) || jsonb_build_array(jsonb_build_array($1::int,$2::int,$3::text)) where userid=$4 and type='main'", [x, y, baseid, uid]);
  taken.add(`${x},${y}`);
}
// Hex neighbours ring (offset coords are fine for "near": we only need nearby free land).
const near = (x: number, y: number, r: number) => { for (let k = 0; k < 40; k++) { const nx = x + Math.round((rnd() * 2 - 1) * r), ny = y + Math.round((rnd() * 2 - 1) * r); if (free(nx, ny)) return [nx, ny]; } return null; };

// 1. Other test accounts already in this world: made-up names, no picture.
const others = (await c.query("select distinct u.userid from bym.world_map_cell w join bym.user u on u.userid=w.uid where w.world_id=$1 and w.uid<>$2 and w.uid>0", [WORLD, YT])).rows;
for (const o of others) await c.query("update bym.user set username=$1, pic_square=null where userid=$2", [name(), o.userid]);

// 2. Seeded players from the other world, moved next to yardtester.
const src = (await c.query("select c.cellid, c.uid, s.basesaveid, s.baseid from bym.world_map_cell c join bym.save s on s.cell_cellid=c.cellid where c.world_id<>$1 and c.base_type=2 and s.type='main' order by c.cellid limit $2", [WORLD, NPLAYERS])).rows;
let moved = 0, outposts = 0;
const R = 16;
for (const p of src) {
  let spot: number[] | null = null;
  for (let k = 0; k < 200 && !spot; k++) { const x = HOME[0] + Math.round((rnd() * 2 - 1) * R), y = HOME[1] + Math.round((rnd() * 2 - 1) * R); if (Math.abs(x - HOME[0]) + Math.abs(y - HOME[1]) > 3 && free(x, y)) spot = [x, y]; }
  if (!spot) continue;
  await c.query("update bym.world_map_cell set world_id=$1, x=$2, y=$3 where cellid=$4", [WORLD, spot[0], spot[1], p.cellid]);
  await c.query("update bym.save set worldid=$1, homebase=jsonb_build_array($2::text,$3::text), outposts='[]'::jsonb, protected=0 where basesaveid=$4", [WORLD, String(spot[0]), String(spot[1]), p.basesaveid]);
  await c.query("update bym.user set username=$1, pic_square=null where userid=$2", [name(), p.uid]);
  taken.add(`${spot[0]},${spot[1]}`);
  moved++;
  const n = 1 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) { const q = near(spot[0], spot[1], 2); if (q) { await addOutpost(p.uid, String(p.baseid), q[0], q[1]); outposts++; } }
}
// 3. yardtester's empire: outposts spread round his home.
let yt = 0;
for (let i = 0; i < NYT; i++) { const q = near(HOME[0], HOME[1], 3 + (i / NYT) * 10); if (q) { await addOutpost(YT, "3502", q[0], q[1]); yt++; } }
await c.query("update bym.world set name='New World' where uuid=$1", [WORLD]);
console.log(JSON.stringify({ world: WORLD, renamedOthers: others.length, moved, outposts, ytOutposts: yt }));
await c.end();
