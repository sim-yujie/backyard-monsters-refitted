import { Migration } from "@mikro-orm/migrations";

export class Migration20261218_AddFlingerData extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE bym.save ADD COLUMN IF NOT EXISTS flingerdata jsonb NULL`);
    this.addSql(`CREATE OR REPLACE FUNCTION bym.flinger_data(b jsonb, h jsonb)
      RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $fn$
      DECLARE k text; entry jsonb; selected jsonb := '{}'; health jsonb := '{}'; id text;
      BEGIN
        IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR
           (h IS NOT NULL AND jsonb_typeof(h) NOT IN ('object', 'null')) THEN RETURN NULL; END IF;
        FOR k, entry IN SELECT * FROM jsonb_each(b) LOOP
          IF jsonb_typeof(entry) <> 'object' THEN CONTINUE; END IF;
          IF entry->'t' IS NULL OR entry->'t' = 'null'::jsonb THEN CONTINUE; END IF;
          -- Unusual JS Number coercions use the whole-row path, rather than approximating them.
          IF jsonb_typeof(entry->'t') NOT IN ('number', 'string') OR
             (entry->>'t') !~ '^\\s*[+-]?([0-9]+(\\.[0-9]*)?|\\.[0-9]+)([eE][+-]?[0-9]+)?\\s*$' THEN RETURN NULL; END IF;
          IF (entry->>'t')::double precision <> 5 THEN CONTINUE; END IF;
          selected := selected || jsonb_build_object(k, entry);
          IF entry->'id' IS NULL THEN id := 'undefined';
          ELSIF entry->'id' = 'null'::jsonb THEN id := 'null';
          ELSIF jsonb_typeof(entry->'id') = 'string' THEN id := entry->>'id';
          ELSIF jsonb_typeof(entry->'id') = 'number' THEN
            IF (entry->>'id')::numeric <> trunc((entry->>'id')::numeric) OR abs((entry->>'id')::numeric) > 9007199254740991 THEN RETURN NULL; END IF;
            id := ((entry->>'id')::numeric)::bigint::text;
          ELSE RETURN NULL; END IF;
          IF h ? id THEN health := health || jsonb_build_object(id, h->id); END IF;
        END LOOP;
        RETURN jsonb_build_object('v', 2, 'b', selected, 'h', health);
      EXCEPTION WHEN OTHERS THEN RETURN NULL;
      END; $fn$`);
    this.addSql(`CREATE OR REPLACE FUNCTION bym.save_sync_flingerdata() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        NEW.flingerdata := CASE WHEN NEW.type IN ('main', 'outpost')
          THEN bym.flinger_data(NEW.buildingdata, NEW.buildinghealthdata) ELSE NULL END;
        RETURN NEW;
      END; $fn$`);
    this.addSql(`CREATE TRIGGER save_sync_flingerdata BEFORE INSERT OR UPDATE OF buildingdata, buildinghealthdata, type, flingerdata
      ON bym.save FOR EACH ROW EXECUTE FUNCTION bym.save_sync_flingerdata()`);
    this.addSql(`UPDATE bym.save SET flingerdata = NULL WHERE type IN ('main', 'outpost')`);
  }
}
