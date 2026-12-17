-- Additive production data: base ministries, Louvor function template, retroactive APPROVED protocols.
-- Safe to re-run. Does not delete people or memberships.

INSERT INTO ministries (
  id, organization_id, church_id, name, slug, visibility, publish_status, created_at, updated_at
)
SELECT
  'min_' || seed.slug,
  church.organization_id,
  church.id,
  seed.name,
  seed.slug,
  'INTERNAL',
  'DRAFT',
  NOW(),
  NOW()
FROM churches church
CROSS JOIN (
  VALUES
    ('atmosfera', 'Atmosfera'),
    ('louvor', 'Louvor'),
    ('adolescentes', 'Adolescentes'),
    ('homens', 'Homens'),
    ('jovens', 'Jovens'),
    ('mulheres', 'Mulheres')
) AS seed(slug, name)
WHERE church.id = 'church_riacho_fundo_1'
ON CONFLICT (church_id, slug) DO NOTHING;

INSERT INTO ministry_roster_modules (id, ministry_id, name, name_key, rules, created_at, updated_at)
SELECT
  'mod_louvor_equipe',
  ministry.id,
  'Equipe de Louvor',
  'equipe de louvor',
  jsonb_build_object(
    'positions', jsonb_build_object(
      'thursday_evening', '[{"label":"Ministro de louvor","count":1,"couple":false,"qualification":"ministro"},{"label":"Bateria","count":1,"couple":false,"qualification":"bateria"},{"label":"Guitarra","count":1,"couple":false,"qualification":"guitarra"},{"label":"Baixo","count":1,"couple":false,"qualification":"baixo"},{"label":"Teclado","count":1,"couple":false,"qualification":"teclado"},{"label":"Violão","count":1,"couple":false,"qualification":"violao"},{"label":"Back vocal","count":1,"couple":false,"qualification":"back_vocal"}]'::jsonb,
      'sunday_morning', '[{"label":"Ministro de louvor","count":1,"couple":false,"qualification":"ministro"},{"label":"Bateria","count":1,"couple":false,"qualification":"bateria"},{"label":"Guitarra","count":1,"couple":false,"qualification":"guitarra"},{"label":"Baixo","count":1,"couple":false,"qualification":"baixo"},{"label":"Teclado","count":1,"couple":false,"qualification":"teclado"},{"label":"Violão","count":1,"couple":false,"qualification":"violao"},{"label":"Back vocal","count":1,"couple":false,"qualification":"back_vocal"}]'::jsonb,
      'sunday_evening', '[{"label":"Ministro de louvor","count":1,"couple":false,"qualification":"ministro"},{"label":"Bateria","count":1,"couple":false,"qualification":"bateria"},{"label":"Guitarra","count":1,"couple":false,"qualification":"guitarra"},{"label":"Baixo","count":1,"couple":false,"qualification":"baixo"},{"label":"Teclado","count":1,"couple":false,"qualification":"teclado"},{"label":"Violão","count":1,"couple":false,"qualification":"violao"},{"label":"Back vocal","count":1,"couple":false,"qualification":"back_vocal"}]'::jsonb
    ),
    'qualifications', '{}'::jsonb,
    'volunteerIds', '[]'::jsonb
  ),
  NOW(),
  NOW()
FROM ministries ministry
WHERE ministry.church_id = 'church_riacho_fundo_1'
  AND ministry.slug = 'louvor'
ON CONFLICT (ministry_id, name_key) DO NOTHING;

INSERT INTO admission_protocols (
  id, person_id, membership_id, organization_id, church_id, status, modality,
  current_step, modality_recorded, documents_complete, secretaria_approved, pastor_approved,
  notes, created_at, updated_at
)
SELECT
  'adm_eklesia_' || membership.id,
  person.id,
  membership.id,
  membership.organization_id,
  membership.church_id,
  'APPROVED',
  'TRANSFERENCIA',
  'pastor',
  TRUE,
  TRUE,
  TRUE,
  TRUE,
  'eklesia-import',
  NOW(),
  NOW()
FROM church_memberships membership
JOIN persons person ON person.id = membership.person_id
WHERE membership.church_id = 'church_riacho_fundo_1'
  AND membership.status = 'ACTIVE'
  AND person.kind = 'MEMBER'
  AND person.id LIKE 'eklesia_%'
  AND NOT EXISTS (
    SELECT 1 FROM admission_protocols protocol
    WHERE protocol.person_id = person.id
      AND protocol.church_id = membership.church_id
  );

INSERT INTO grants (id, user_id, role_id, organization_id, church_id, created_at)
SELECT
  'grant_gustavo_membro',
  users.id,
  roles.id,
  church.organization_id,
  church.id,
  NOW()
FROM users
JOIN roles ON roles.code = 'MEMBRO'
JOIN churches church ON church.id = 'church_riacho_fundo_1'
WHERE lower(users.email) = 'gustavo.marques.lopes@gmail.com'
  AND NOT EXISTS (
    SELECT 1
    FROM grants existing
    WHERE existing.user_id = users.id
      AND existing.role_id = roles.id
      AND existing.organization_id = church.organization_id
      AND existing.church_id = church.id
      AND existing.ministry_id IS NULL
  );
