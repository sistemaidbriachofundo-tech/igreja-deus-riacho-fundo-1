-- Reparação revisável de demoMinistry01. Não contém credencial.
-- Este arquivo termina em ROLLBACK. Não foi executado: este ambiente não tem DATABASE_URL.
-- Só rode depois de confirmar current_database() = idriacho1_hml
-- e current_setting('neon.branch_id', true) = br-twilight-bonus-b6moawk7.
-- Troque o ROLLBACK final por COMMIT somente depois de ler as contagens.

-- Leitura. Não grava.
SELECT current_database() AS database_name,
       current_setting('neon.branch_id', true) AS neon_branch_id;

WITH alvo AS (
  SELECT r.id AS roster_id, r.status, r.service_at
  FROM rosters r
  WHERE r.ministry_id = 'demoMinistry01'
    AND r.status = 'DRAFT'
    AND r.service_at >= TIMESTAMPTZ '2026-12-01 00:00:00+00'
    AND r.service_at < TIMESTAMPTZ '2027-02-01 00:00:00+00'
    AND NOT EXISTS (
      SELECT 1
      FROM roster_slots s
      JOIN roster_assignments a ON a.slot_id = s.id
      WHERE s.roster_id = r.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM roster_slots s
      JOIN roster_slot_invitations i ON i.slot_id = s.id
      WHERE s.roster_id = r.id
    )
)
SELECT
  (SELECT count(*) FROM alvo) AS rascunhos_vazios,
  (SELECT count(*)
     FROM roster_slots s
     JOIN alvo ON alvo.roster_id = s.roster_id
    WHERE lower(s.role_label) = 'equipe de louvor'
      AND s.required_qualification IS NULL) AS vagas_genericas_vazias,
  (SELECT count(*)
     FROM rosters r
    WHERE r.ministry_id = 'demoMinistry01'
      AND r.status <> 'DRAFT'
      AND r.service_at >= TIMESTAMPTZ '2026-12-01 00:00:00+00'
      AND r.service_at < TIMESTAMPTZ '2027-02-01 00:00:00+00') AS escalas_nao_rascunho,
  (SELECT count(*)
     FROM rosters r
    WHERE r.ministry_id = 'demoMinistry01'
      AND r.status = 'DRAFT'
      AND r.service_at >= TIMESTAMPTZ '2026-12-01 00:00:00+00'
      AND r.service_at < TIMESTAMPTZ '2027-02-01 00:00:00+00'
      AND (
        EXISTS (
          SELECT 1 FROM roster_slots s
          JOIN roster_assignments a ON a.slot_id = s.id
          WHERE s.roster_id = r.id
        )
        OR EXISTS (
          SELECT 1 FROM roster_slots s
          JOIN roster_slot_invitations i ON i.slot_id = s.id
          WHERE s.roster_id = r.id
        )
      )) AS rascunhos_com_historico;

-- Batismo e cargo só de pessoas sintéticas. Sem telefone e sem e-mail na projeção.
SELECT p.id,
       p.display_name,
       p.baptism_date,
       m.ecclesiastical_roles
FROM persons p
JOIN church_memberships m ON m.person_id = p.id
WHERE (p.email LIKE '%@example.test' OR p.id LIKE 'qacomp_%')
  AND (p.baptism_date IS NOT NULL OR cardinality(m.ecclesiastical_roles) > 0)
ORDER BY p.display_name;

-- Partidas sintéticas cujo débito não fecha com o crédito. Não cria conciliação.
SELECT e.id, e.description, e.amount_cents,
       COALESCE(SUM(l.amount_cents) FILTER (WHERE l.side = 'DEBIT'), 0) AS debito,
       COALESCE(SUM(l.amount_cents) FILTER (WHERE l.side = 'CREDIT'), 0) AS credito
FROM ledger_entries e
JOIN ledger_entry_lines l ON l.entry_id = e.id
WHERE e.description ILIKE '%sintét%' OR e.description ILIKE '%sintet%' OR e.description ILIKE '%qacomp%'
GROUP BY e.id, e.description, e.amount_cents
HAVING COALESCE(SUM(l.amount_cents) FILTER (WHERE l.side = 'DEBIT'), 0)
    <> COALESCE(SUM(l.amount_cents) FILTER (WHERE l.side = 'CREDIT'), 0);

-- Endereços sintéticos já gravados. Esta consulta não atualiza ninguém.
SELECT
  count(*) FILTER (WHERE address LIKE 'Região administrativa sintética,%') AS regiao_sintetica,
  count(*) FILTER (WHERE address LIKE 'Região demonstrativa sem casa,%') AS regiao_demonstrativa,
  count(*) FILTER (WHERE address IS NULL OR btrim(address) = '') AS sem_endereco
FROM persons
WHERE email LIKE '%@example.test' OR id LIKE 'qacomp_%';

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'idriacho1_hml' THEN
    RAISE EXCEPTION 'database não autorizado';
  END IF;
  IF coalesce(current_setting('neon.branch_id', true), '') <> 'br-twilight-bonus-b6moawk7' THEN
    RAISE EXCEPTION 'ramo neon não confirmado';
  END IF;
END $$;

CREATE TEMP TABLE louvor_alvo ON COMMIT DROP AS
SELECT r.id AS roster_id
FROM rosters r
WHERE r.ministry_id = 'demoMinistry01'
  AND r.status = 'DRAFT'
  AND r.service_at >= TIMESTAMPTZ '2026-12-01 00:00:00+00'
  AND r.service_at < TIMESTAMPTZ '2027-02-01 00:00:00+00'
  AND NOT EXISTS (
    SELECT 1 FROM roster_slots s
    JOIN roster_assignments a ON a.slot_id = s.id
    WHERE s.roster_id = r.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM roster_slots s
    JOIN roster_slot_invitations i ON i.slot_id = s.id
    WHERE s.roster_id = r.id
  );

CREATE TEMP TABLE louvor_antes ON COMMIT DROP AS
SELECT s.id
FROM roster_slots s
JOIN louvor_alvo a ON a.roster_id = s.roster_id
WHERE lower(s.role_label) = 'equipe de louvor'
  AND s.required_qualification IS NULL
  AND NOT EXISTS (SELECT 1 FROM roster_assignments x WHERE x.slot_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM roster_slot_invitations i WHERE i.slot_id = s.id);

DELETE FROM roster_slots s
USING louvor_antes antes
WHERE s.id = antes.id
  AND NOT EXISTS (SELECT 1 FROM roster_assignments x WHERE x.slot_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM roster_slot_invitations i WHERE i.slot_id = s.id);

INSERT INTO roster_slots (id, roster_id, role_label, requires_couple, required_qualification, sort_order)
SELECT 'qa-fn-' || a.roster_id || '-' || fn.qualification,
       a.roster_id,
       fn.label,
       false,
       fn.qualification,
       fn.sort_order
FROM louvor_alvo a
CROSS JOIN (
  VALUES
    ('Ministro de louvor', 'ministro', 0),
    ('Bateria', 'bateria', 1),
    ('Guitarra', 'guitarra', 2),
    ('Baixo', 'baixo', 3),
    ('Teclado', 'teclado', 4),
    ('Violão', 'violao', 5),
    ('Back vocal', 'back_vocal', 6)
) AS fn(label, qualification, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM roster_slots s
  WHERE s.roster_id = a.roster_id
    AND s.required_qualification = fn.qualification
);

SELECT
  (SELECT count(*) FROM louvor_alvo) AS rascunhos,
  (SELECT count(*) FROM louvor_antes) AS vagas_removidas,
  (SELECT count(*)
     FROM roster_slots s
     JOIN louvor_alvo a ON a.roster_id = s.roster_id
    WHERE s.required_qualification IN
      ('ministro', 'bateria', 'guitarra', 'baixo', 'teclado', 'violao', 'back_vocal')) AS funcoes_gravadas;

-- Revisão obrigatória. Não persiste.
ROLLBACK;
