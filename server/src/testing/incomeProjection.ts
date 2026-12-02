/** Query-builder surface for in-memory yard tests; database guards use real EMs. */
export const incomeProjectionStandIn = (
  find: (entity: unknown, where: Record<string, any>, options: { fields: string[] }) => Promise<any[]>,
  held: (entity: unknown, id: number) => unknown = () => undefined
) => ({
  async tryFlush() {},
  getUnitOfWork: () => ({ getById: held }),
  createQueryBuilder(entity: unknown) {
    let fields: string[];
    let where: Record<string, any>;
    return {
      select(value: string[]) { fields = value; return this; },
      where(value: Record<string, any>) { where = value; return this; },
      execute() { return find(entity, where, { fields }); },
    };
  },
});
