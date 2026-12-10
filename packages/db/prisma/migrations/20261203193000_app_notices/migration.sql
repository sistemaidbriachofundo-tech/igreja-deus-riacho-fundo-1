-- Canal oficial no aplicativo. Não apaga aviso, escala nem consentimento existente.
CREATE TABLE "app_notices" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "recipient_person_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3),
    "claimed_at" TIMESTAMP(3),
    "push_receipts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "app_notices_church_id_recipient_person_id_created_at_idx" ON "app_notices"("church_id", "recipient_person_id", "created_at");

ALTER TABLE "app_notices" ADD CONSTRAINT "app_notices_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "app_notices" ADD CONSTRAINT "app_notices_recipient_person_id_fkey" FOREIGN KEY ("recipient_person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
