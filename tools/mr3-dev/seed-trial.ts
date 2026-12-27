import { MikroORM } from "@mikro-orm/core";
import config from "./src/mikro-orm.config";
import { Save } from "./src/database/models/save.model";
import { User } from "./src/database/models/user.model";
import { overworldYardSandbox } from "./src/utils/sandbox/overworldYard";
import bcrypt from "bcrypt";
if (
  process.env.DB_HOST !== "db" ||
  process.env.DB_NAME !== "vanilla_mr3" ||
  process.env.ENV !== "local"
)
  throw Error("Trial database only");
const orm = await MikroORM.init({ ...config, debug: false });
const em = orm.em.fork();
for (const username of ["Scout", "Lookout"]) {
  const email = username.toLowerCase() + "@mr3.invalid";
  // This release is missing the old front-page news JPEGs. Skip these on
  // fresh fixture yards, just as the upstream sandbox skips archived news.
  const existing = await em.findOne(User, { email }, { populate: ["save"] });
  const news = overworldYardSandbox({ username, userid: 0 } as User).frontpage;
  Object.assign(news.News, { "3_14_0": { name: "3_14_0", seen: Math.floor(Date.now() / 1000) } });
  if (existing) {
    const yard = existing.save;
    if (yard && !yard.savetime && !Object.keys(yard.frontpage ?? {}).length) {
      yard.frontpage = news;
      await em.flush();
    }
    continue;
  }
  const user = em.create(User, {
    username,
    email,
    password: await bcrypt.hash(process.env.TRIAL_PASS!, 10),
  });
  await em.persist(user).flush();
  const s = await Save.createMainSave(em, user);
  const base = overworldYardSandbox(user);
  s.frontpage = news;
  for (const k of [
    "buildingdata",
    "champion",
    "stats",
    "academy",
    "monsterbaiter",
    "monsters",
    "lockerdata",
    "quests",
    "rewards",
    "storedata",
    "inventory",
    "catapult",
    "flinger",
    "mushrooms",
  ]) {
    if (k in base && k in s) s[k] = base[k];
  }
  s.buildingdata["9201"] = { id: 9201, t: 11, l: 3, X: -185, Y: -15 };
  s.resources = {
    r1: 15000000,
    r2: 15000000,
    r3: 15000000,
    r4: 15000000,
    r1max: 25000000,
    r2max: 25000000,
    r3max: 25000000,
    r4max: 25000000,
  };
  s.level = 40;
  s.points = "13000000";
  s.tutorialstage = 205;
  s.protected = 0;
  s.credits = 20000;
  await em.flush();
  console.log(
    user.username,
    "ready",
    s.baseid,
    Object.keys(s.buildingdata).length,
  );
}
await orm.close(true);
