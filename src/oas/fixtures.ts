/**
 * OAS — Backend-shaped mock fixtures.
 *
 * Every row here matches, 1:1, the columns of the SQL tables defined in
 * `OAS/db/migrations/*.sql`. When the real Supabase backend goes live,
 * these fixtures can be inserted verbatim (minus the `id` if using
 * `gen_random_uuid()`), and every field, enum and FK will already line up.
 *
 * UI code should keep importing view models from `@/oas/demo`; those
 * exports are now *derived* from these fixtures via `deriveUiPosts()`
 * / `deriveUiEvents()` etc., so the shape sent to Postgres is the
 * single source of truth.
 */

/* =====================================================================
 * Enums — mirror db/migrations/001_extensions_enums.sql
 * ===================================================================== */

export type AppRole =
  | 'operator' | 'team_lead' | 'maintenance' | 'quality'
  | 'prod_manager' | 'director' | 'process_engineer' | 'admin';

export type PostState =
  | 'production' | 'material_wait' | 'changeover'
  | 'technical_stop' | 'quality_stop' | 'unassigned';

export type EventType =
  | 'technical_stop' | 'quality_stop' | 'material_wait' | 'changeover' | 'other_stop';

export type EventStatus =
  | 'declared' | 'notified' | 'acknowledged' | 'on_site' | 'resolved' | 'closed' | 'cancelled';

export type ClosureType = 'resolved' | 'palliative' | 'no_fault' | 'cancelled';
export type EscalationLevel = 'none' | 'level_1' | 'level_2';
export type DeclarationKind = 'production' | 'scrap' | 'rework';
export type ShiftCode = 'morning' | 'afternoon' | 'night' | 'custom';
export type Criticality = 'low' | 'medium' | 'high' | 'critical';
export type CauseDomain = 'stop' | 'scrap' | 'root_cause';
export type OrderStatus = 'planned' | 'in_progress' | 'done' | 'cancelled';
export type CheckType = 'first_part' | 'in_process' | 'final';
export type CheckResult = 'ok' | 'rework' | 'scrap';
export type NotifyChannel = 'push' | 'sms' | 'in_app' | 'email';
export type NotifyResponse = 'coming' | 'busy' | 'delegated';

/* =====================================================================
 * Row types — one interface per table, columns match the SQL exactly.
 * ISO strings stand in for `timestamptz`; `null` matches SQL NULL.
 * ===================================================================== */

export interface TenantRow {
  id: string; name: string; slug: string;
  locale_default: string; timezone: string;
  settings: Record<string, unknown>;
  is_active: boolean;
  created_at: string; updated_at: string;
}

export interface ProfileRow {
  id: string; tenant_id: string;
  full_name: string; employee_code: string | null;
  phone: string | null; locale: string;
  pin_hash: string | null; biometric_enrolled: boolean;
  is_active: boolean;
  created_at: string; updated_at: string;
}

export interface UserRoleRow {
  id: string; user_id: string; tenant_id: string;
  role: AppRole;
  scope_site_id: string | null; scope_zone_id: string | null;
  created_at: string;
}

export interface SiteRow {
  id: string; tenant_id: string; code: string; name: string;
  timezone: string; address: string | null;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface ZoneRow {
  id: string; tenant_id: string; site_id: string;
  code: string; name: string; sort_order: number;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface LineRow {
  id: string; tenant_id: string; zone_id: string;
  code: string; name: string; sort_order: number;
  target_oee: number | null;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface PostRow {
  id: string; tenant_id: string; line_id: string;
  code: string; name: string;
  qr_token: string; qr_rotated_at: string | null;
  sort_order: number; is_active: boolean;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface EquipmentRow {
  id: string; tenant_id: string; post_id: string | null;
  code: string; name: string;
  serial_number: string | null; manufacturer: string | null;
  commissioned_at: string | null; criticality: Criticality;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface ProductRow {
  id: string; tenant_id: string;
  reference: string; name: string; customer: string | null;
  unit: string;
  archived_at: string | null; created_at: string; updated_at: string;
}

export interface RoutingRow {
  id: string; tenant_id: string; product_id: string; post_id: string;
  cycle_time_sec: number | null; theoretical_rate_per_hour: number | null;
  changeover_target_min: number | null; operators_required: number;
  created_at: string; updated_at: string;
}

export interface ProductionOrderRow {
  id: string; tenant_id: string; order_number: string;
  product_id: string; line_id: string | null;
  quantity_planned: number; quantity_produced: number; quantity_scrapped: number;
  due_date: string | null; status: OrderStatus; priority: number;
  created_at: string; updated_at: string;
}

export interface ShiftTemplateRow {
  id: string; tenant_id: string; site_id: string;
  code: ShiftCode; name: string;
  start_time: string; end_time: string; crosses_midnight: boolean;
  break_minutes: number; is_active: boolean;
  created_at: string; updated_at: string;
}

export interface AssignmentRow {
  id: string; tenant_id: string;
  work_date: string; shift_template_id: string;
  post_id: string; user_id: string;
  production_order_id: string | null;
  assigned_by: string | null; note: string | null;
  created_at: string; updated_at: string;
}

export interface PostSessionRow {
  id: string; tenant_id: string; client_event_id: string;
  post_id: string; user_id: string;
  assignment_id: string | null; production_order_id: string | null;
  shift_template_id: string | null;
  started_at: string; ended_at: string | null;
  started_via: string;
  received_at: string; created_at: string;
}

export interface CauseRow {
  id: string; tenant_id: string; parent_id: string | null;
  domain: CauseDomain; code: string;
  label_fr: string; label_ar: string; icon: string | null;
  event_type: EventType | null; default_criticality: Criticality;
  sort_order: number; is_active: boolean;
  created_at: string; updated_at: string;
}

export interface DeclarationRow {
  id: string; tenant_id: string; client_event_id: string;
  post_id: string; user_id: string;
  production_order_id: string | null; product_id: string | null;
  kind: DeclarationKind; quantity: number;
  scrap_cause_id: string | null; note: string | null;
  declared_at: string; received_at: string; created_at: string;
}

export interface EventRow {
  id: string; tenant_id: string; client_event_id: string;
  post_id: string; line_id: string;
  production_order_id: string | null;
  declared_by: string; assignee_id: string | null;
  type: EventType; cause_id: string | null;
  status: EventStatus; criticality: Criticality;
  escalation: EscalationLevel; closure_type: ClosureType | null;
  declared_at: string; acknowledged_at: string | null;
  on_site_at: string | null; resolved_at: string | null; closed_at: string | null;
  sla_target_min: number; note: string | null;
  created_at: string; updated_at: string;
}

export interface EventTransitionRow {
  id: string; tenant_id: string; event_id: string;
  from_status: EventStatus | null; to_status: EventStatus;
  actor_id: string | null; at: string; note: string | null;
}

export interface PostStateRow {
  post_id: string; tenant_id: string;
  state: PostState; since: string;
  active_event_id: string | null; active_session_id: string | null;
  updated_at: string;
}

export interface KpiDailyRow {
  id: string; tenant_id: string;
  scope: 'post' | 'line' | 'zone' | 'site';
  scope_id: string; work_date: string;
  availability: number; performance: number; quality: number; oee: number;
  produced_ok: number; produced_nok: number;
  stops_count: number; stop_minutes: number; mttr_min: number;
}

/* =====================================================================
 * Seed data — a single tenant, 1 site / 1 zone / 3 lines / 15 posts.
 * IDs use stable, human-readable UUIDs (`00000000-0000-0000-0000-...`)
 * so tests and screenshots stay reproducible.
 * ===================================================================== */

/** Fixture timestamps are relative to app start so durations stay realistic. */
const NOW = new Date().toISOString();
const uid = (bucket: string, n: number) =>
  `00000000-0000-0000-${bucket.padStart(4, '0')}-${String(n).padStart(12, '0')}`;

export const TENANT_ID = uid('tnt', 1);

export const tenants: TenantRow[] = [{
  id: TENANT_ID, name: 'Atelier Démo Sfax', slug: 'atelier-demo',
  locale_default: 'fr', timezone: 'Africa/Tunis',
  settings: { oee_mode: 'full' },
  is_active: true, created_at: NOW, updated_at: NOW,
}];

export const sites: SiteRow[] = [{
  id: uid('site', 1), tenant_id: TENANT_ID, code: 'SFX-01',
  name: 'Sfax — Usine 1', timezone: 'Africa/Tunis',
  address: 'Zone industrielle Sfax, Tunisie',
  archived_at: null, created_at: NOW, updated_at: NOW,
}];

export const zones: ZoneRow[] = [{
  id: uid('zone', 1), tenant_id: TENANT_ID, site_id: sites[0].id,
  code: 'ASSY', name: 'Assemblage', sort_order: 1,
  archived_at: null, created_at: NOW, updated_at: NOW,
}];

const LINE_CODES = ['A', 'B', 'C'] as const;
export const lines: LineRow[] = LINE_CODES.map((code, i) => ({
  id: uid('line', i + 1), tenant_id: TENANT_ID, zone_id: zones[0].id,
  code: `LN-${code}`, name: `Ligne ${code}`, sort_order: i + 1,
  target_oee: 75, archived_at: null, created_at: NOW, updated_at: NOW,
}));

/** Machine-state cycle used to seed 15 posts (matches previous demo). */
const STATE_CYCLE: PostState[] = [
  'production', 'production', 'technical_stop', 'production', 'material_wait',
  'production', 'quality_stop', 'changeover', 'production', 'unassigned',
  'production', 'production', 'material_wait', 'production', 'production',
];

export const posts: PostRow[] = STATE_CYCLE.map((_, i) => ({
  id: uid('post', i + 1), tenant_id: TENANT_ID,
  line_id: lines[i % lines.length].id,
  code: `PO-${101 + i}`, name: `Poste ${101 + i}`,
  qr_token: `qr_${(101 + i).toString(36)}_${TENANT_ID.slice(-6)}`,
  qr_rotated_at: NOW, sort_order: i + 1, is_active: true,
  archived_at: null, created_at: NOW, updated_at: NOW,
}));

export const equipments: EquipmentRow[] = posts.map((p, i) => ({
  id: uid('equp', i + 1), tenant_id: TENANT_ID, post_id: p.id,
  code: `EQ-${101 + i}`, name: `Équipement ${101 + i}`,
  serial_number: `SN-${10000 + i}`, manufacturer: ['Bosch', 'Siemens', 'ABB'][i % 3],
  commissioned_at: '2023-01-15',
  criticality: (['medium', 'high', 'critical', 'medium'] as Criticality[])[i % 4],
  archived_at: null, created_at: NOW, updated_at: NOW,
}));

export const products: ProductRow[] = Array.from({ length: 6 }, (_, i) => ({
  id: uid('prod', i + 1), tenant_id: TENANT_ID,
  reference: `REF-${4021 + i}`, name: `Produit ${4021 + i}`,
  customer: ['Nord Industries', 'Helios Energy', 'Vertex Build'][i % 3],
  unit: 'pcs', archived_at: null, created_at: NOW, updated_at: NOW,
}));

export const productionOrders: ProductionOrderRow[] = posts.map((_, i) => ({
  id: uid('pord', i + 1), tenant_id: TENANT_ID,
  order_number: `OF-2026-${880 + i}`,
  product_id: products[i % products.length].id,
  line_id: lines[i % lines.length].id,
  quantity_planned: 500, quantity_produced: 120 + i * 15, quantity_scrapped: i % 4,
  due_date: '2026-08-15',
  status: (i < 12 ? 'in_progress' : 'planned') as OrderStatus,
  priority: i % 3,
  created_at: NOW, updated_at: NOW,
}));

const PROFILE_NAMES = ['Amine M.', 'Sara B.', 'Youssef K.', 'Nadia R.', 'Karim T.', 'Sonia B.'];
export const profiles: ProfileRow[] = PROFILE_NAMES.map((full_name, i) => ({
  id: uid('prof', i + 1), tenant_id: TENANT_ID,
  full_name, employee_code: `EMP-${100 + i}`,
  phone: `+21620${100000 + i}`, locale: 'fr',
  pin_hash: null, biometric_enrolled: false, is_active: true,
  created_at: NOW, updated_at: NOW,
}));

export const userRoles: UserRoleRow[] = [
  { id: uid('urol', 1), user_id: profiles[0].id, tenant_id: TENANT_ID, role: 'operator',     scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
  { id: uid('urol', 2), user_id: profiles[1].id, tenant_id: TENANT_ID, role: 'operator',     scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
  { id: uid('urol', 3), user_id: profiles[2].id, tenant_id: TENANT_ID, role: 'team_lead',    scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
  { id: uid('urol', 4), user_id: profiles[3].id, tenant_id: TENANT_ID, role: 'quality',      scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
  { id: uid('urol', 5), user_id: profiles[4].id, tenant_id: TENANT_ID, role: 'maintenance',  scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
  { id: uid('urol', 6), user_id: profiles[5].id, tenant_id: TENANT_ID, role: 'prod_manager', scope_site_id: sites[0].id, scope_zone_id: null, created_at: NOW },
];

export const shiftTemplates: ShiftTemplateRow[] = [
  { id: uid('shft', 1), tenant_id: TENANT_ID, site_id: sites[0].id, code: 'morning',   name: 'Matin',      start_time: '06:00', end_time: '14:00', crosses_midnight: false, break_minutes: 30, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('shft', 2), tenant_id: TENANT_ID, site_id: sites[0].id, code: 'afternoon', name: 'Après-midi', start_time: '14:00', end_time: '22:00', crosses_midnight: false, break_minutes: 30, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('shft', 3), tenant_id: TENANT_ID, site_id: sites[0].id, code: 'night',     name: 'Nuit',       start_time: '22:00', end_time: '06:00', crosses_midnight: true,  break_minutes: 30, is_active: true, created_at: NOW, updated_at: NOW },
];

/** Stop / scrap causes shared across the workshop. */
export const causes: CauseRow[] = [
  { id: uid('caus', 1), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'MP-01', label_fr: 'Rupture matière',       label_ar: 'انقطاع المادة',       icon: null, event_type: 'material_wait',   default_criticality: 'medium', sort_order: 1, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('caus', 2), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'TC-01', label_fr: 'Panne pneumatique',     label_ar: 'عطل هوائي',           icon: null, event_type: 'technical_stop',  default_criticality: 'high',   sort_order: 2, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('caus', 3), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'TC-02', label_fr: 'Panne électrique',      label_ar: 'عطل كهربائي',         icon: null, event_type: 'technical_stop',  default_criticality: 'high',   sort_order: 3, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('caus', 4), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'QU-01', label_fr: 'Défaut d’aspect',       label_ar: 'عيب في المظهر',       icon: null, event_type: 'quality_stop',    default_criticality: 'medium', sort_order: 4, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('caus', 5), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'CS-01', label_fr: 'Changement de série',   label_ar: 'تغيير الإنتاج',       icon: null, event_type: 'changeover',      default_criticality: 'low',    sort_order: 5, is_active: true, created_at: NOW, updated_at: NOW },
  { id: uid('caus', 6), tenant_id: TENANT_ID, parent_id: null, domain: 'stop', code: 'TC-03', label_fr: 'Bourrage machine',      label_ar: 'انسداد الآلة',        icon: null, event_type: 'technical_stop',  default_criticality: 'medium', sort_order: 6, is_active: true, created_at: NOW, updated_at: NOW },
];

/** Live board of open events; ISO timestamps + SLA target in minutes. */
const evt = (
  n: number, post_idx: number, type: EventType, cause_code: string,
  status: EventStatus, declared_min_ago: number, sla: number, assignee_idx?: number,
): EventRow => {
  const declared = new Date(Date.parse(NOW) - declared_min_ago * 60_000).toISOString();
  const post = posts[post_idx];
  const cause = causes.find((c) => c.code === cause_code) ?? null;
  return {
    id: uid('evnt', n), tenant_id: TENANT_ID,
    client_event_id: uid('cevt', n),
    post_id: post.id, line_id: post.line_id,
    production_order_id: productionOrders[post_idx]?.id ?? null,
    declared_by: profiles[0].id,
    assignee_id: assignee_idx != null ? profiles[assignee_idx].id : null,
    type, cause_id: cause?.id ?? null,
    status,
    criticality: cause?.default_criticality ?? 'medium',
    escalation: 'none',
    closure_type: status === 'closed' ? 'resolved' : null,
    declared_at: declared,
    acknowledged_at: status !== 'declared' ? declared : null,
    on_site_at:  ['on_site', 'resolved', 'closed'].includes(status) ? declared : null,
    resolved_at: ['resolved', 'closed'].includes(status) ? declared : null,
    closed_at:   status === 'closed' ? declared : null,
    sla_target_min: sla, note: null,
    created_at: declared, updated_at: declared,
  };
};

export const events: EventRow[] = [
  evt(1, 2,  'technical_stop', 'TC-01', 'on_site',  40, 15, 4),
  evt(2, 6,  'quality_stop',   'QU-01', 'declared', 30, 20),
  evt(3, 4,  'material_wait',  'MP-01', 'notified', 25, 20),
  evt(4, 7,  'changeover',     'CS-01', 'on_site',  20, 45, 5),
  evt(5, 12, 'material_wait',  'MP-01', 'resolved', 60, 20, 0),
];

/** Current post state — one row per post, `since` is a timestamp. */
export const postStates: PostStateRow[] = posts.map((p, i) => {
  const state = STATE_CYCLE[i];
  const activeEvent = events.find((e) => e.post_id === p.id && e.status !== 'closed');
  const sinceMin = 3 + ((i * 7) % 52);
  return {
    post_id: p.id, tenant_id: TENANT_ID, state,
    since: new Date(Date.parse(NOW) - sinceMin * 60_000).toISOString(),
    active_event_id: activeEvent?.id ?? null,
    active_session_id: null,
    updated_at: NOW,
  };
});

/** Today's OEE snapshot at site scope. */
export const kpiDaily: KpiDailyRow[] = [{
  id: uid('kpid', 1), tenant_id: TENANT_ID, scope: 'site', scope_id: sites[0].id,
  work_date: '2026-07-27',
  availability: 84, performance: 87, quality: 93, oee: 68,
  produced_ok: 1284, produced_nok: 96,
  stops_count: 17, stop_minutes: 143, mttr_min: 11,
}];

/* =====================================================================
 * Adapters — turn backend rows into the view models `@/oas/demo` exports.
 * Keep the UI decoupled from the storage layer.
 * ===================================================================== */

const DB_STATE_TO_UI: Record<PostState,
  'production' | 'material' | 'changeover' | 'technical' | 'quality' | 'idle'> = {
  production: 'production',
  material_wait: 'material',
  changeover: 'changeover',
  technical_stop: 'technical',
  quality_stop: 'quality',
  unassigned: 'idle',
};

const DB_EVENT_TO_UI: Record<EventType, 'technical' | 'quality' | 'material' | 'changeover'> = {
  technical_stop: 'technical',
  quality_stop: 'quality',
  material_wait: 'material',
  changeover: 'changeover',
  other_stop: 'technical',
};

export function dbPostStateToUi(s: PostState) { return DB_STATE_TO_UI[s]; }
