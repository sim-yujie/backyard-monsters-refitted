import { MikroORM } from "@mikro-orm/core";
import config from "./src/mikro-orm.config";
if (
  process.env.DB_HOST !== "db" ||
  process.env.DB_NAME !== "vanilla_mr3" ||
  process.env.ENV !== "local"
)
  throw Error("Trial database only");
const orm = await MikroORM.init({ ...config, debug: false });
const em = orm.em.fork();
if (!(await em.execute("select to_regclass('bym.save') as s"))[0].s)
  await orm.schema.create();
await orm.migrator.up();
console.log("Schema ready");
await orm.close(true);
