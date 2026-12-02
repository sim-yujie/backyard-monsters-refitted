import { expect, test } from "bun:test";
import { SQL } from "bun";
import { flingerDataSave } from "./flingerData.js";
import { flingerLevelAt, secondsUntilFlingerLevelChanges } from "./derivedLevels.js";

// Explicit opt-in: only a migrated local database, never the application's default.
test.skipIf(process.env.D1_DB_TEST !== "1")("SQL slice equivalence and every trigger dependency", async () => {
  if (!process.env.DB_NAME) throw new Error("DB_NAME required");
  const db = new SQL({ database: process.env.DB_NAME, hostname: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), username: process.env.DB_USER, password: process.env.DB_PASSWORD });
  try {
    await db.begin(async (tx) => {
      await tx.unsafe(`CREATE TEMP TABLE d1_fixture (buildingdata jsonb, buildinghealthdata jsonb, savetime bigint, flinger integer, flingerdata jsonb, type text DEFAULT 'main') ON COMMIT DROP`);
      await tx.unsafe(`CREATE TRIGGER sync BEFORE INSERT OR UPDATE OF buildingdata, buildinghealthdata, type, flingerdata ON d1_fixture FOR EACH ROW EXECUTE FUNCTION bym.save_sync_flingerdata()`);
      for (const buildings of [null, "malformed JSON", [], { bad: null },
        { a: { id: "9", t: "5", l: 2, cU: 150, cL: 999, hl: 2, wd: 1 }, b: { id: 2, t: 5, l: 1, cB: 90, prefab: 4 }, wall: { id: 3, t: 21 } },
        { a: { id: 9, t: "0x5", l: 2, cU: 90 } },
        { a: { id: "009", t: "5.0000000000000001", l: 2, cU: 90 } },
        { a: { id: 9, t: 5, l: 0, cB: 150, blueprint: 1 } },
      ]) for (const health of [null, {}, { "9": 0, "3": 4 }]) {
        await tx.unsafe("DELETE FROM d1_fixture");
        await tx.unsafe("INSERT INTO d1_fixture (buildingdata, buildinghealthdata, savetime, flinger, flingerdata) VALUES ($1::text::jsonb, $2::text::jsonb, 900, 2, null)", [JSON.stringify(buildings), JSON.stringify(health)]);
        const [row] = await tx.unsafe("SELECT * FROM d1_fixture");
        const decoded = flingerDataSave(row.flingerdata, row);
        if (buildings && typeof buildings === "object" && !Array.isArray(buildings) &&
            !JSON.stringify(buildings).includes("0x5")) expect(decoded).toBeDefined();
        const slice = decoded ?? row;
        for (const now of [900, 1000, 1200]) {
          const level = flingerLevelAt(row, now);
          expect(flingerLevelAt(slice, now)).toBe(level);
          expect(secondsUntilFlingerLevelChanges(slice, now, level, 300)).toBe(secondsUntilFlingerLevelChanges(row, now, level, 300));
        }
        if (row.flingerdata) expect(row.flingerdata.h["3"]).toBeUndefined();
      }
      await tx.unsafe("DELETE FROM d1_fixture");
      await tx.unsafe(`INSERT INTO d1_fixture (buildingdata, buildinghealthdata, savetime, flinger, flingerdata) VALUES ('{"a":{"id":9,"t":5,"l":2,"cU":90}}', '{}', 900, 2, null)`);
      await tx.unsafe(`UPDATE d1_fixture SET buildinghealthdata = '"malformed"'::jsonb`);
      const [malformed] = await tx.unsafe("SELECT * FROM d1_fixture");
      expect(flingerDataSave(malformed.flingerdata, malformed)).toBeUndefined();
      // Preserve the legacy failure for impossible health shapes rather than silently granting reach.
      expect(() => flingerLevelAt(malformed, 1000)).toThrow();
      await tx.unsafe("UPDATE d1_fixture SET buildinghealthdata = '{}'::jsonb");
      // A sentinel proves scalar-only updates never enter the extraction trigger.
      await tx.unsafe("ALTER TABLE d1_fixture DISABLE TRIGGER sync");
      await tx.unsafe(`UPDATE d1_fixture SET flingerdata = '{"sentinel":true}'`);
      await tx.unsafe("ALTER TABLE d1_fixture ENABLE TRIGGER sync");
      await tx.unsafe("UPDATE d1_fixture SET savetime = 990, flinger = 4");
      const [scalar] = await tx.unsafe("SELECT * FROM d1_fixture");
      expect(scalar.flingerdata).toEqual({ sentinel: true });
      await tx.unsafe("UPDATE d1_fixture SET buildingdata = buildingdata");
      for (const assignment of ["savetime = 1000", "flinger = 4", `buildinghealthdata = '{"9":0}'`, `buildingdata = '{}'`, `flingerdata = '{"v":0}'`]) {
        await tx.unsafe(`UPDATE d1_fixture SET ${assignment}`);
        const [row] = await tx.unsafe("SELECT *, bym.flinger_data(buildingdata, buildinghealthdata) AS expected FROM d1_fixture");
        expect(row.flingerdata).toEqual(row.expected);
      }
      for (const type of ["tribe", "inferno", "outpost", "main"]) {
        await tx.unsafe("UPDATE d1_fixture SET type = $1", [type]);
        const [row] = await tx.unsafe("SELECT * FROM d1_fixture");
        expect(row.flingerdata === null).toBe(!["main", "outpost"].includes(type));
      }
      await tx.unsafe("DELETE FROM d1_fixture");
      await tx.unsafe("INSERT INTO d1_fixture (type, buildingdata) VALUES ('tribe', '{}'::jsonb), ('inferno', '{}'::jsonb)");
      const excluded = await tx.unsafe("SELECT * FROM d1_fixture");
      for (const row of excluded) expect(row.flingerdata).toBeNull();

    });
  } finally { await db.close(); }
});
