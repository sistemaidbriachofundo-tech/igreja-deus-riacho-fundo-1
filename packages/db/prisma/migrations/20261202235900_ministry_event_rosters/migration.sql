-- Uma escala por ministério em cada evento. A escala deixa de ser única no evento.
DROP INDEX IF EXISTS "rosters_portal_event_id_key";

CREATE UNIQUE INDEX "rosters_portal_event_id_ministry_id_key"
  ON "rosters" ("portal_event_id", "ministry_id");

-- Evento sem ministério continua com no máximo uma escala legada.
CREATE UNIQUE INDEX "rosters_portal_event_without_ministry_key"
  ON "rosters" ("portal_event_id")
  WHERE "ministry_id" IS NULL AND "portal_event_id" IS NOT NULL;
