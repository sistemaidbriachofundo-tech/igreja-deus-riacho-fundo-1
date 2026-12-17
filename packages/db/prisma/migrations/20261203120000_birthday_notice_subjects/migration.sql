-- Assuntos do aviso diário. Não altera o aviso já gravado e não apaga linha.
CREATE TABLE "birthday_notice_subjects" (
    "notice_id" TEXT NOT NULL,
    "subject_person_id" TEXT NOT NULL,

    CONSTRAINT "birthday_notice_subjects_pkey" PRIMARY KEY ("notice_id","subject_person_id")
);

CREATE INDEX "birthday_notice_subjects_subject_person_id_idx" ON "birthday_notice_subjects"("subject_person_id");

ALTER TABLE "birthday_notice_subjects" ADD CONSTRAINT "birthday_notice_subjects_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "birthday_notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
