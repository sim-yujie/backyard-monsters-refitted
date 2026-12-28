import type { MikroORM } from "@mikro-orm/postgresql";

/** Runs `call` while another connection holds a row it wants, which commits `write` a moment later: `call` waits for it. */
export const behindWrite = async <T>(orm: MikroORM, query: string, params: unknown[], call: () => Promise<T>): Promise<T> => {
  let holding = () => {};
  const held = new Promise<void>((resolve) => (holding = resolve));
  const writing = orm.em.fork().transactional(async (tx) => {
    await tx.execute(query, params);
    holding();
    await Bun.sleep(400);
  });
  await held;
  const [answer] = await Promise.all([call(), writing]);
  return answer;
};
