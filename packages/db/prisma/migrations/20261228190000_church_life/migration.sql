-- Vida da igreja no aplicativo: comunicação, contribuição, sentimento, Kids e suporte.
-- Somente tabelas novas. Não altera dados existentes.

CREATE TABLE "church_life_posts" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "media_url" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "church_life_posts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_contributions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INFORMED',
    "note" TEXT,
    "receiving_account_id" TEXT,
    "informed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMP(3),
    "confirmed_by_user_id" TEXT,

    CONSTRAINT "member_contributions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_pulse_checks" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "mood" TEXT NOT NULL,
    "note" TEXT,
    "share_with_pastoral" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_pulse_checks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "kids_rooms" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "age_label" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kids_rooms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "kids_check_ins" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "child_person_id" TEXT NOT NULL,
    "guardian_person_id" TEXT NOT NULL,
    "pickup_code" TEXT NOT NULL,
    "checked_in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checked_out_at" TIMESTAMP(3),

    CONSTRAINT "kids_check_ins_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "support_requests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reply" TEXT,
    "replied_at" TIMESTAMP(3),
    "replied_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "church_life_posts_church_id_kind_published_published_at_idx" ON "church_life_posts"("church_id", "kind", "published", "published_at");
CREATE INDEX "member_contributions_church_id_status_informed_at_idx" ON "member_contributions"("church_id", "status", "informed_at");
CREATE INDEX "member_contributions_person_id_informed_at_idx" ON "member_contributions"("person_id", "informed_at");
CREATE INDEX "member_pulse_checks_church_id_share_with_pastoral_created_at_idx" ON "member_pulse_checks"("church_id", "share_with_pastoral", "created_at");
CREATE INDEX "member_pulse_checks_person_id_created_at_idx" ON "member_pulse_checks"("person_id", "created_at");
CREATE INDEX "kids_rooms_church_id_active_idx" ON "kids_rooms"("church_id", "active");
CREATE INDEX "kids_check_ins_church_id_checked_out_at_checked_in_at_idx" ON "kids_check_ins"("church_id", "checked_out_at", "checked_in_at");
CREATE INDEX "kids_check_ins_child_person_id_checked_out_at_idx" ON "kids_check_ins"("child_person_id", "checked_out_at");
CREATE INDEX "support_requests_church_id_status_created_at_idx" ON "support_requests"("church_id", "status", "created_at");
CREATE INDEX "support_requests_person_id_created_at_idx" ON "support_requests"("person_id", "created_at");

ALTER TABLE "church_life_posts" ADD CONSTRAINT "church_life_posts_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_contributions" ADD CONSTRAINT "member_contributions_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_contributions" ADD CONSTRAINT "member_contributions_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_pulse_checks" ADD CONSTRAINT "member_pulse_checks_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_pulse_checks" ADD CONSTRAINT "member_pulse_checks_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kids_rooms" ADD CONSTRAINT "kids_rooms_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kids_check_ins" ADD CONSTRAINT "kids_check_ins_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kids_check_ins" ADD CONSTRAINT "kids_check_ins_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "kids_rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kids_check_ins" ADD CONSTRAINT "kids_check_ins_child_person_id_fkey" FOREIGN KEY ("child_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kids_check_ins" ADD CONSTRAINT "kids_check_ins_guardian_person_id_fkey" FOREIGN KEY ("guardian_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_requests" ADD CONSTRAINT "support_requests_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_requests" ADD CONSTRAINT "support_requests_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
