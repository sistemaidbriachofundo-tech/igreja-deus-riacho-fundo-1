-- A migração 20261105170000 tentou remover como constraint um índice único.
-- A unicidade por usuário, papel, congregação e ministério continua vigente.
ALTER TABLE "grants" DROP CONSTRAINT IF EXISTS "grants_user_id_role_id_organization_id_church_id_key";
DROP INDEX IF EXISTS "grants_user_id_role_id_organization_id_church_id_key";
