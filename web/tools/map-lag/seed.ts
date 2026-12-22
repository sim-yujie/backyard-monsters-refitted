/**
 * Fills a test database copy with a late-game Map Room 2 (bug #120): land round the test player's
 * yard nearly all outposts, a third of them the player's own, the rest forty other owners', with
 * alliances, damage, shields and Starter Kits, and a quiet part of the map with camps only.
 * Never run on a shared or live database.
 *
 *   cd server && DB_NAME=<copy> bun ../web/tools/map-lag/seed.ts <userid>
 */
import { SQL } from "bun";
import { generateNoise, getTerrainHeight } from "../../../server/src/services/maproom/v2/generateMap.ts";

const database = process.env.DB_NAME ?? "";
if (!/_lag_db$/.test(database)) throw new Error("DB_NAME must be a *_lag_db copy");
const sql = new SQL({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database });
const me = Number(process.argv[2]);
const RADIUS = 38;
const OWN_RADIUS = 20;
const QUIET = { x: 120, y: 120 };

let state = 7;
const random = (): number => ((state = (state * 48271) % 2147483647) / 2147483647);

const [main] = await sql`select worldid, homebase, homebaseid, basesaveid from bym.save where userid = ${me} and type = 'main'`;
const world = main.worldid as string;
const [hx, hy] = (main.homebase as string[]).map(Number) as [number, number];
const noise = generateNoise(world);

// Three alliances besides the player's, and forty owners who have a main yard.
const owners = (await sql`select u.userid from bym."user" u join bym.save s on s.userid = u.userid and s.type = 'main' where u.userid <> ${me} order by u.userid limit 40`).map((row: { userid: number }) => row.userid) as number[];
for (let i = 0; i < 3; i++) {
  await sql`insert into bym.alliance select (jsonb_populate_record(a, jsonb_build_object('id', ${100 + i}::int, 'name', ${["Night Shift", "Mud Kings", "The Long Tail"][i]}::text, 'image', ${i + 1}::int, 'leader_userid', ${owners[i]}::int))).* from bym.alliance a where id = 1 on conflict do nothing`;
}
for (const [i, id] of owners.entries()) await sql`update bym."user" set alliance_id = ${i % 5 === 4 ? null : i % 5 === 3 ? 1 : 100 + (i % 5)} where userid = ${id}`;

const taken = new Set((await sql`select x, y from bym.world_map_cell where world_id = ${world}`).map((c: { x: number; y: number }) => `${c.x},${c.y}`));
const seeds = owners.map((uid) => ({ uid, x: hx + (random() * 2 - 1) * RADIUS, y: hy + (random() * 2 - 1) * RADIUS }));
const cells: { x: number; y: number; h: number; uid: number }[] = [];
for (let x = hx - RADIUS; x <= hx + RADIUS; x++) {
  for (let y = hy - RADIUS; y <= hy + RADIUS; y++) {
    const h = getTerrainHeight(noise, x, y);
    if (h <= 99 || taken.has(`${x},${y}`) || random() < 0.06) continue;
    const far = Math.hypot(x - hx, y - hy);
    const near = seeds.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b));
    cells.push({ x, y, h, uid: far < OWN_RADIUS && random() < 0.75 ? me : near.uid });
  }
}
// The quiet part: a few own outposts, far apart, so it is in sight.
for (const [dx, dy] of [[0, 0], [-7, 0], [7, 0], [0, -7], [0, 7], [-7, -7], [7, 7], [-7, 7], [7, -7]] as const) {
  for (let step = 0; step < 4; step++) {
    const x = QUIET.x + dx + step, y = QUIET.y + dy;
    const h = getTerrainHeight(noise, x, y);
    if (h > 99 && !taken.has(`${x},${y}`)) { cells.push({ x, y, h, uid: me }); break; }
  }
}

const columns = (await sql`select column_name from information_schema.columns where table_schema = 'bym' and table_name = 'save'`).map((c: { column_name: string }) => c.column_name) as string[];
const templates = (await sql`select basesaveid from bym.save where userid = ${me} and type = 'outpost' order by basesaveid`).map((r: { basesaveid: number }) => r.basesaveid) as number[];
const home = new Map((await sql`select userid, homebaseid from bym.save where type = 'main' and userid = any(${sql.array([me, ...owners], "INT")})`).map((r: { userid: number; homebaseid: string }) => [r.userid, r.homebaseid]));
const now = Math.floor(Date.now() / 1000);
const set: Record<string, string> = {
  basesaveid: "nextval('bym.save_basesaveid_seq')", baseid: "$2", cell_cellid: "$3", homebaseid: "$4", userid: "$5", saveuserid: "$5",
  damage: "$6", destroyed: "$7", protected: "$8", starterkit: "$9", flinger: "$10", worldid: "$11", attacks: "'[]'::jsonb",
};
const insert = `insert into bym.save (${columns.map((c) => `"${c}"`).join(",")}) select ${columns.map((c) => set[c] ?? `"${c}"`).join(",")} from bym.save where basesaveid = $1`;
const mine: [number, number, string][] = [];
for (const cell of cells) {
  const baseid = `7${String(cell.uid).padStart(7, "0")}${cell.x}${cell.y}`;
  const [row] = await sql`insert into bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id) values (${baseid}, 2, ${cell.uid}, ${cell.x}, ${cell.y}, 3, ${cell.h}, ${world}) returning cellid`;
  const damage = random() < 0.3 ? Math.floor(random() * 100) : 0;
  await sql.unsafe(insert, [templates[Math.floor(random() * templates.length)], baseid, row.cellid, home.get(cell.uid) ?? "0", cell.uid, damage, damage >= 90 ? 1 : 0, random() < 0.25 ? now + 30 * 86400 : 0, Math.floor(random() * 4), cell.uid === me ? 4 : 0, world]);
  if (cell.uid === me) mine.push([cell.x, cell.y, baseid]);
}
await sql`update bym.save set outposts = coalesce(outposts, '[]'::jsonb) || ${mine}::jsonb where basesaveid = ${main.basesaveid}`;
console.log(JSON.stringify({ world, home: [hx, hy], quiet: QUIET, outposts: cells.length, own: mine.length }));
await sql.end();
