/**
 * Política explícita de anonimização.
 * Cada coluna do schema Prisma recebe uma ação. Coluna desconhecida aborta.
 * O valor novo não é hash do valor antigo.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SCHEMA = fileURLToPath(new URL("../../packages/db/prisma/schema.prisma", import.meta.url));

export const DROP_TABLES = [
  "access_invitations",
  "mail_deliveries",
  "auth_sessions",
  "mfa_challenges",
  "user_mfa_factors",
  "rate_limit_buckets",
  "auth_attempt_windows",
  "push_device_tokens",
  "roster_push_subscriptions",
  "communication_outbox",
  "outbox_delivery_events",
  "event_payment_webhook_receipts",
  "oidc_provider_configs",
];

const BOOKKEEPING_TABLES = new Set(["_prisma_migrations"]);

const COLUMN_TARGET = {
  organization_id: "organizations",
  church_id: "churches",
  home_church_id: "churches",
  person_id: "persons",
  user_id: "users",
  household_id: "households",
  admission_id: "admission_protocols",
  requirement_id: "admission_document_requirements",
  membership_id: "church_memberships",
  from_membership_id: "church_memberships",
  to_membership_id: "church_memberships",
  roster_id: "rosters",
  ministry_id: "ministries",
  slot_id: "roster_slots",
  group_id: "small_groups",
  case_id: "pastoral_cases",
  template_id: "message_templates",
  outbox_id: "communication_outbox",
  grant_id: "grants",
  event_id: "portal_events",
  entry_id: "ledger_entries",
  reversal_of_entry_id: "ledger_entries",
  import_batch_id: "bank_import_batches",
  reconciliation_id: "reconciliations",
  fund_id: "funds",
  cost_center_id: "cost_centers",
  track_id: "discipleship_tracks",
  stage_id: "discipleship_track_stages",
  enrollment_id: "discipleship_enrollments",
  class_id: "course_classes",
  course_id: "courses",
  asset_id: "church_assets",
  session_id: "course_sessions",
  modality_id: "event_modalities",
  lot_id: "event_lots",
  registration_id: "event_registrations",
  intent_id: "event_payment_intents",
  account_id: "ledger_accounts",
  parent_id: "ledger_accounts",
  replaced_by_id: "auth_sessions",
  actor_user_id: "users",
  uploaded_by_user_id: "users",
  created_by_user_id: "users",
  updated_by_user_id: "users",
  recorded_by_user_id: "users",
  scanned_by_user_id: "users",
  authorized_by_user_id: "users",
  rejected_by_user_id: "users",
  requested_by_user_id: "users",
  reviewed_by_user_id: "users",
  drafted_by_user_id: "users",
  published_by_user_id: "users",
  granted_by_user_id: "users",
  responsible_user_id: "users",
  substitute_user_id: "users",
  recipient_user_id: "users",
  assigned_to_user_id: "users",
  first_approved_by_user_id: "users",
  second_approved_by_user_id: "users",
  from_responsible_person_id: "persons",
  to_responsible_person_id: "persons",
  submitted_by_person_id: "persons",
  recipient_person_id: "persons",
  subject_person_id: "persons",
  legal_guardian_person_id: "persons",
  partner_person_id: "persons",
  responsible_person_id: "persons",
  from_church_id: "churches",
  to_church_id: "churches",
  leader_person_id: "persons",
  mentor_person_id: "persons",
  teacher_person_id: "persons",
  assignee_person_id: "persons",
  substitute_person_id: "persons",
  lodging_option_id: "event_lodging_options",
  meal_option_id: "event_meal_options",
  transport_option_id: "event_transport_options",
  payment_intent_id: "event_payment_intents",
  content_id: "cms_contents",
  revision_id: "cms_content_revisions",
  module_id: "ministry_roster_modules",
  roster_module_id: "ministry_roster_modules",
  occurrence_id: "church_service_occurrences",
  service_order_id: "service_orders",
  catalog_id: "system_setting_catalog",
  setting_id: "system_setting_catalog",
  small_group_id: "small_groups",
  meeting_id: "group_meetings",
  letter_id: "church_letters",
  transfer_id: "membership_transfers",
  credential_id: "member_credentials",
  budget_id: "budgets",
  period_id: "accounting_periods",
  receiving_account_id: "church_receiving_accounts",
  line_id: "ledger_entry_lines",
  attachment_id: "ledger_entry_attachments",
  batch_id: "bank_import_batches",
  statement_line_id: "bank_statement_lines",
  invitation_id: "access_invitations",
  factor_id: "user_mfa_factors",
  challenge_id: "mfa_challenges",
  session_family_id: "auth_sessions",
  vocal_profile_person_id: "persons",
  repertoire_id: "worship_repertoires",
  dossier_id: "person_dossier_files",
  scanner_grant_id: "event_scanner_grants",
  prayer_request_id: "prayer_requests",
  notice_subject_id: "birthday_notice_subjects",
  bell_id: "prayer_bells",
  asset_history_id: "church_asset_history",
  consent_id: "communication_consents",
  preference_id: "volunteer_serving_preferences",
  impediment_id: "volunteer_impediments",
  availability_id: "volunteer_availabilities",
  interest_id: "volunteer_interests",
  assignment_id: "roster_assignments",
  response_id: "roster_assignment_responses",
  ticket_id: "event_participant_tickets",
  guardian_authorization_id: "event_guardian_authorizations",
  worship_item_id: "worship_repertoire_items",
};

const POLYMORPHIC = new Set(["resource_id", "source_id", "scope_id", "notice_id"]);

const PERSONAL_DATES = new Set(["birthDate", "baptismDate", "weddingDate", "firstAttendedOn"]);

const EMAIL = new Set(["email", "notificationEmail", "participantEmail", "toAddress"]);
const PHONE = new Set(["phone", "contactWhatsApp"]);
const URLS = new Set(["imageUrl", "coverImageUrl", "photoUrl", "issuerUrl", "redirectUri", "path"]);
const SECRETS = new Set([
  "passwordHash", "tokenHash", "secretCiphertext", "refreshTokenHash", "authzFingerprint",
  "opaqueToken", "pdfPortraitHash", "fileHash", "payloadHash", "sha256", "storageKey",
  "pdfStorageKey", "photoStorageKey", "pixKey", "pixCopiaECola", "pixTxid", "providerRef",
  "attemptRef", "providerPaymentId", "providerMessageId", "bankCreditReference",
  "mercadoPagoCollectorId", "clientSecretRef", "clientId", "keyHash", "bucketKey", "p256dh",
  "auth", "token", "idempotencyKey", "dedupeKey", "checkInCode", "familyId", "externalRef",
  "requestId", "key",
]);
const CODES = new Set(["slug", "code", "scopeKey"]);
const TEXT = new Set([
  "displayName", "label", "description", "notes", "rejectionReason", "title", "bodyText",
  "summary", "body", "note", "message", "notesInternal", "scheduleText", "participationInfo",
  "locationText", "guardianDisplayName", "participantName", "acknowledgmentText", "meetsAtHint",
  "meetingAddress", "address", "locationName", "arrivalContactName", "arrivalInstructions",
  "reason", "revokeReason", "filename", "stubNote", "memo", "subject", "bodyRendered",
  "lastError", "errorMessage", "fromLocation", "toLocation", "deviceLabel", "responsible",
  "microphone", "equipment", "fileName", "materials", "merchantCity", "scopes", "name",
  "providerTemplateName", "costCenter", "appId", "location",
]);
const STRUCTURAL = new Set([
  "status", "kind", "source", "outcome", "role", "contentType", "pdfContentType", "valueType",
  "serviceType", "musicalKey", "month", "templateCode", "sourceType", "eventType", "resultStatus",
  "challengeKind", "currency", "locale", "channel", "provider", "side", "groupKey", "action",
  "resourceType",
]);

const CATALOG = new Set([
  "organizations.name",
  "churches.name",
  "roles.name",
  "roles.code",
  "ministries.name",
  "cost_centers.name",
  "cost_centers.code",
  "funds.name",
  "funds.code",
  "ledger_accounts.name",
  "ledger_accounts.code",
  "ledger_accounts.cost_center",
  "courses.name",
  "courses.code",
  "course_classes.name",
  "church_assets.name",
  "church_assets.code",
  "event_modalities.name",
  "event_modalities.code",
  "event_lots.name",
  "event_lots.code",
  "event_lodging_options.name",
  "event_lodging_options.code",
  "event_meal_options.name",
  "event_meal_options.code",
  "event_transport_options.name",
  "event_transport_options.code",
  "message_templates.name",
  "message_templates.code",
  "discipleship_tracks.name",
  "discipleship_tracks.code",
  "discipleship_track_stages.title",
  "discipleship_track_stages.code",
  "admission_document_requirements.label",
  "admission_document_requirements.code",
  "ministry_roster_modules.name",
  "ministry_roster_modules.name_key",
  "roster_slots.role_label",
  "roster_slots.required_qualification",
  "roster_slots.sector",
  "roster_slots.zone",
  "roster_slots.side",
  "system_setting_catalog.key",
]);

const ARRAY_ACTION = {
  roster_ids: "remap_array",
  gallery_urls: "clear_array",
  push_receipts: "clear_array",
  functions: "keep",
  privileged_role_codes: "keep",
  ecclesiastical_roles: "keep",
};

const SCALARS = new Set(["String", "Boolean", "Int", "BigInt", "Float", "Decimal", "DateTime", "Json", "Bytes"]);

export function parsePrismaModels(text) {
  const enums = new Set();
  const models = [];
  let current = null;
  let inEnum = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line || line.startsWith("///")) continue;
    if (/^enum\s+(\w+)/.test(line)) {
      enums.add(line.match(/^enum\s+(\w+)/)[1]);
      inEnum = true;
      current = null;
      continue;
    }
    if (inEnum) {
      if (line.startsWith("}")) inEnum = false;
      continue;
    }
    const model = line.match(/^model\s+(\w+)/);
    if (model) {
      current = { name: model[1], table: null, fields: [], relations: [] };
      models.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("}")) {
      current = null;
      continue;
    }
    const table = line.match(/@@map\("([a-z0-9_]+)"\)/);
    if (table) {
      current.table = table[1];
      continue;
    }
    if (line.startsWith("@@")) continue;
    const field = line.match(/^(\w+)\s+(\w+)(\[\])?/);
    if (!field) continue;
    const [, name, type, list] = field;
    if (line.includes("@relation")) {
      const fk = line.match(/fields:\s*\[([^\]]+)\]/);
      if (fk) {
        current.relations.push({
          type,
          fields: fk[1].split(",").map((item) => item.trim()),
        });
      }
      continue;
    }
    if (list && !SCALARS.has(type) && !enums.has(type)) continue;
    const column = line.match(/@map\("([a-z0-9_]+)"\)/);
    current.fields.push({
      name,
      type,
      list: Boolean(list),
      column: column?.[1] ?? name,
      isId: /@id\b/.test(line),
      optional: /\?/.test(line.slice(line.indexOf(type))),
    });
  }
  const names = new Set(models.map((model) => model.name));
  for (const model of models) model.fields = model.fields.filter((field) => !names.has(field.type));
  const tableOf = new Map(models.map((model) => [model.name, model.table]));
  for (const model of models) {
    if (!model.table) throw new Error(`Modelo sem @@map: ${model.name}`);
    model.fk = new Map();
    for (const relation of model.relations) {
      const target = tableOf.get(relation.type);
      if (!target) throw new Error(`Relação sem tabela: ${model.name} -> ${relation.type}`);
      for (const field of relation.fields) model.fk.set(field, target);
    }
  }
  return { models, enums };
}

function classify(model, field, enums) {
  const key = `${model.table}.${field.column}`;
  if (DROP_TABLES.includes(model.table)) return { action: "drop", nullable: field.optional };
  if (field.list) {
    const arrayAction = ARRAY_ACTION[field.column];
    if (!arrayAction) throw new Error(`Array sem política: ${key}`);
    return { action: arrayAction, nullable: field.optional };
  }
  if (field.type === "String" && field.isId && !model.fk.has(field.name) && !COLUMN_TARGET[field.column]) {
    return { action: "remap_pk", nullable: false };
  }
  const target = model.fk.get(field.name) ?? COLUMN_TARGET[field.column];
  if (target && (field.type === "String" || field.isId)) {
    return { action: "remap", target, nullable: field.optional };
  }
  if (POLYMORPHIC.has(field.column) && field.type === "String") {
    return { action: "remap_loose", nullable: field.optional };
  }
  if (field.type === "Json") return { action: "json", nullable: field.optional };
  if (field.type === "Bytes") return { action: "bytes", nullable: field.optional };
  if (enums.has(field.type) || ["Boolean", "Int", "BigInt", "Float", "Decimal"].includes(field.type)) {
    return { action: "keep", nullable: field.optional };
  }
  if (field.type === "DateTime") {
    return { action: PERSONAL_DATES.has(field.name) ? "date" : "keep", nullable: field.optional };
  }
  if (field.type !== "String") throw new Error(`Tipo sem política: ${key} ${field.type}`);
  if (CATALOG.has(key) || STRUCTURAL.has(field.name)) return { action: "keep", nullable: field.optional };
  if (EMAIL.has(field.name)) return { action: "email", nullable: field.optional };
  if (PHONE.has(field.name)) return { action: "phone", nullable: field.optional };
  if (URLS.has(field.name)) return { action: "url", nullable: field.optional };
  if (SECRETS.has(field.name)) return { action: "secret", nullable: field.optional };
  if (CODES.has(field.name)) return { action: "code", nullable: field.optional };
  if (TEXT.has(field.name)) return { action: "text", nullable: field.optional };
  throw new Error(`Coluna sem política: ${key} (${field.name})`);
}

export function buildPolicy(text = readFileSync(SCHEMA, "utf8")) {
  const { models, enums } = parsePrismaModels(text);
  const columns = [];
  for (const model of models) {
    for (const field of model.fields) {
      const decision = classify(model, field, enums);
      columns.push({
        table: model.table,
        column: field.column,
        model: model.name,
        field: field.name,
        ...decision,
      });
    }
  }
  const tables = new Set(models.map((model) => model.table));
  const seen = new Set();
  for (const column of columns) {
    const key = `${column.table}.${column.column}`;
    if (seen.has(key)) throw new Error(`Coluna repetida: ${key}`);
    seen.add(key);
    if (!/^[a-z_][a-z0-9_]*$/.test(column.table) || !/^[a-z_][a-z0-9_]*$/.test(column.column)) {
      throw new Error(`Identificador recusado: ${key}`);
    }
    if (column.target && !tables.has(column.target)) throw new Error(`Alvo inexistente: ${key} -> ${column.target}`);
  }
  return { columns, dropTables: [...DROP_TABLES], bookkeeping: [...BOOKKEEPING_TABLES] };
}

export function assertInventory(policy, dbColumns) {
  const expected = new Map(policy.columns.map((column) => [`${column.table}.${column.column}`, column]));
  const actual = new Set(dbColumns.map((column) => `${column.table}.${column.column}`));
  const missing = [];
  const extra = [];
  for (const key of expected.keys()) if (!actual.has(key)) missing.push(key);
  for (const column of dbColumns) {
    const key = `${column.table}.${column.column}`;
    if (BOOKKEEPING_TABLES.has(column.table)) continue;
    if (!expected.has(key)) extra.push(key);
  }
  if (missing.length || extra.length) {
    const error = new Error(`Inventário recusado. Sem política: ${extra.length}. Ausentes no banco: ${missing.length}.`);
    error.code = "POLICY_GAP";
    error.extra = extra;
    error.missing = missing;
    throw error;
  }
}
