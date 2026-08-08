/**
 * Referential store — M1 (référentiels) + M2 (comptes) front-end state.
 *
 * Everything the supervision console can *edit* lives here and is persisted
 * to localStorage, so cadences, approved causes, users and imported rows
 * survive a reload and are visible from the operator app.
 *
 * Row shapes mirror `db/migrations/003_referentials.sql` /
 * `002_identity.sql`, so the switch to the real backend is a query change.
 */

import { useSyncExternalStore } from 'react';

import { POSTS, STOP_REASONS, type EventKind } from './demo';
import { logAudit } from './auditStore';
import { profiles as DB_PROFILES, products as DB_PRODUCTS, shiftTemplates as DB_SHIFTS, userRoles } from './fixtures';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export const ROLE_KEYS = [
  'operator', 'team_lead', 'prod_manager', 'maintenance',
  'quality', 'process_engineer', 'director', 'hr_admin',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export interface CadenceVersion { rate: number; version: number; since: string }
export interface CadenceRow extends CadenceVersion {
  ref: string;
  equipment: string;
  history: CadenceVersion[];
}

export interface CauseProposal {
  id: string;
  label: string;
  post: string;
  by: string;
  at: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface UserRow {
  id: string;
  name: string;
  code: string;
  role: RoleKey;
  active: boolean;
  interim: boolean;
  pin: string | null;
  /** BL-012 — perimeter: allowed line keys. Empty array = whole site. */
  scopeLines: string[];
}

/** A cause approved from the review queue, usable by operators right away. */
export interface CustomReason {
  code: string;
  label: string;
  kind: EventKind;
}

export interface ImportRecord {
  dataset: string;
  file: string;
  rows: number;
  at: string;
}

/** BL-003 — a catalogue reference; `internalCode` is the plant-side code. */
export interface ProductRow { ref: string; label: string; customer: string; internalCode?: string }

/** BL-002 — machines & moulds attached to the post hierarchy, editable. */
export interface EquipmentRow {
  code: string;
  kind: 'machine' | 'mould';
  post: string;
  model: string;
  /** moulds: cavities → parts per cycle */
  partsPerCycle: number;
}

/** BL-043 — a signed shift report (hand-over note + signatory). */
export interface ShiftSignOff {
  id: string;
  shift: string;
  note: string;
  by: string;
  at: string;
}

/** BL-009 — shift calendar (2×8 / 3×8 / 4×8 / journée) with deducted breaks. */
export interface ShiftRow {
  code: string;
  name: string;
  /** HH:MM */
  start: string;
  /** HH:MM */
  end: string;
  /** minutes of paid break deducted from the theoretical opening time */
  breakMinutes: number;
  active: boolean;
}

/** BL-007 — level-2 leaf under an approved cause family. */
export interface CauseChild { code: string; label: string }

/** BL-007 — editable 2-level cause tree: family → detail, mapped to a service. */
export interface CauseNode {
  code: string;
  /** i18n key for the seeded families, plain text for user-created ones. */
  labelKey?: string;
  label?: string;
  /** Service the cause is routed to (technical / quality / material / changeover). */
  kind: EventKind;
  criticality: 'low' | 'medium' | 'high';
  children: CauseChild[];
  active: boolean;
}

export interface RefState {
  cadences: CadenceRow[];
  proposals: CauseProposal[];
  users: UserRow[];
  customReasons: CustomReason[];
  products: ProductRow[];
  imports: ImportRecord[];
  /** BL-026 — cause usage counter, drives "most frequent first" ordering. */
  causeUsage: Record<string, number>;
  signOffs: ShiftSignOff[];
  /** BL-009 — editable shift calendars with break deduction. */
  shifts: ShiftRow[];
  equipment: EquipmentRow[];
  /** BL-001 / BL-036 — post codes flagged as critical. */
  criticalPosts: string[];
  /** BL-007 — editable cause tree (2 levels + service mapping + criticality). */
  causeTree: CauseNode[];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const KEY = 'oas.referentials.v1';

const SEED_CADENCES: CadenceRow[] = [
  { ref: 'REF-4021', equipment: 'MC-01', rate: 96, version: 3, since: '2026-05-04', history: [
    { rate: 90, version: 2, since: '2026-02-11' }, { rate: 84, version: 1, since: '2025-11-02' }] },
  { ref: 'REF-4022', equipment: 'MC-02', rate: 132, version: 2, since: '2026-03-19', history: [
    { rate: 120, version: 1, since: '2025-12-08' }] },
  { ref: 'REF-4023', equipment: 'MC-03', rate: 72, version: 1, since: '2026-01-15', history: [] },
];

const SEED_EQUIPMENT: EquipmentRow[] = [
  { code: 'MC-01', kind: 'machine', post: 'PO-101', model: 'Engel Victory 200T', partsPerCycle: 1 },
  { code: 'MC-02', kind: 'machine', post: 'PO-102', model: 'Arburg 320C', partsPerCycle: 1 },
  { code: 'MC-03', kind: 'machine', post: 'PO-201', model: 'Haitian MA 160', partsPerCycle: 1 },
  { code: 'MO-14', kind: 'mould', post: 'PO-101', model: 'Boitier A', partsPerCycle: 4 },
  { code: 'MO-22', kind: 'mould', post: 'PO-102', model: 'Capot B', partsPerCycle: 2 },
  { code: 'MO-31', kind: 'mould', post: 'PO-201', model: 'Support C', partsPerCycle: 8 },
];

/** Posts whose equipment is commissioned as `critical` in the fixtures. */
const SEED_CRITICAL = ['PO-103', 'PO-107', 'PO-111', 'PO-115'];

const SEED_PROPOSALS: CauseProposal[] = [
  { id: 'p1', label: 'Fuite circuit de refroidissement', post: 'PO-102', by: 'Yassine H.', at: '09:12', status: 'pending' },
  { id: 'p2', label: 'Étiquettes manquantes', post: 'PO-107', by: 'Ines K.', at: '10:03', status: 'pending' },
  { id: 'p3', label: 'Attente cariste', post: 'PO-113', by: 'Sami R.', at: '10:41', status: 'pending' },
];

/** BL-007 — seeded families come from the shared stop reasons, with 2nd-level details. */
const SEED_CHILDREN: Record<string, string[]> = {
  'MP-01': ['Rupture composant', 'Attente cariste', 'Matière non conforme'],
  'TC-01': ['Fuite air', 'Vérin bloqué'],
  'TC-02': ['Disjonction', 'Capteur HS'],
  'QU-01': ['Défaut aspect', 'Cote hors tolérance'],
  'CS-01': ['Changement moule', 'Réglage démarrage'],
  'TC-03': ['Bourrage buse', 'Bourrage éjection'],
};

const SEED_CRITICALITY: Record<string, CauseNode['criticality']> = {
  'MP-01': 'medium', 'TC-01': 'high', 'TC-02': 'high',
  'QU-01': 'medium', 'CS-01': 'low', 'TC-03': 'medium',
};

const SEED_CAUSE_TREE: CauseNode[] = STOP_REASONS.map((r) => ({
  code: r.code,
  labelKey: r.labelKey,
  kind: r.kind,
  criticality: SEED_CRITICALITY[r.code] ?? 'medium',
  active: true,
  children: (SEED_CHILDREN[r.code] ?? []).map((label, i) => ({
    code: `${r.code}.${i + 1}`,
    label,
  })),
}));

function seed(): RefState {
  return {
    causeTree: SEED_CAUSE_TREE,
    cadences: SEED_CADENCES,

    proposals: SEED_PROPOSALS,
    users: DB_PROFILES.map((p) => ({
      id: p.id,
      name: p.full_name,
      code: p.employee_code ?? '—',
      role: (userRoles.find((r) => r.user_id === p.id)?.role ?? 'operator') as RoleKey,
      active: p.is_active,
      interim: false,
      // Seeded accounts get a deterministic 4-digit PIN (matricule digits),
      // so sign-in is really gated — no "any code works" fallback.
      pin: (p.employee_code ?? '').replace(/\D/g, '').slice(-4).padStart(4, '0') || '0000',
      scopeLines: [],
    })),
    customReasons: [],
    products: DB_PRODUCTS.map((p) => ({ ref: p.reference, label: p.name, customer: p.customer ?? '' })),
    imports: [],
    signOffs: [],
    shifts: DB_SHIFTS.map((s) => ({
      code: s.code,
      name: s.name,
      start: s.start_time,
      end: s.end_time,
      breakMinutes: s.break_minutes,
      active: s.is_active,
    })),
    equipment: SEED_EQUIPMENT,
    criticalPosts: SEED_CRITICAL,
    causeUsage: { 'TC-01': 9, 'MP-01': 7, 'QU-01': 4, 'CS-01': 3, 'TC-02': 2, 'TC-03': 1 },
  };
}

function read(): RefState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed();
    return { ...seed(), ...(JSON.parse(raw) as Partial<RefState>) };
  } catch {
    return seed();
  }
}

let state: RefState = typeof window === 'undefined' ? seed() : read();
const listeners = new Set<() => void>();

function commit(next: RefState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode — keep the in-memory copy */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getRefState(): RefState {
  return state;
}

export function useRefState(): RefState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/* ------------------------------------------------------------------ */
/* Actions — cadences (BL-004 / BL-005)                                */
/* ------------------------------------------------------------------ */

/** Saving a cadence creates a new version; the previous one is archived. */
export function saveCadence(ref: string, rate: number) {
  if (!Number.isFinite(rate) || rate <= 0) return;
  commit({
    ...state,
    cadences: state.cadences.map((c) =>
      c.ref === ref
        ? {
            ...c,
            rate,
            version: c.version + 1,
            since: new Date().toISOString().slice(0, 10),
            history: [{ rate: c.rate, version: c.version, since: c.since }, ...c.history],
          }
        : c,
    ),
  });
  logAudit('cadence.update', `cadence ${ref}`, `${rate} p/h`);
}

export function addCadence(ref: string, equipment: string, rate: number) {
  if (!ref.trim() || !equipment.trim() || !Number.isFinite(rate) || rate <= 0) return;
  if (state.cadences.some((c) => c.ref === ref.trim())) return saveCadence(ref.trim(), rate);
  commit({
    ...state,
    cadences: [
      ...state.cadences,
      { ref: ref.trim(), equipment: equipment.trim(), rate, version: 1, since: new Date().toISOString().slice(0, 10), history: [] },
    ],
  });
  logAudit('cadence.create', `cadence ${ref.trim()}`, `${rate} p/h · ${equipment}`);
}

/* ------------------------------------------------------------------ */
/* Actions — cause review (BL-008)                                     */
/* ------------------------------------------------------------------ */

export function reviewProposal(id: string, status: 'approved' | 'rejected', kind: EventKind = 'technical') {
  const proposal = state.proposals.find((p) => p.id === id);
  if (!proposal) return;
  const customReasons =
    status === 'approved'
      ? [...state.customReasons, { code: `NC-${String(state.customReasons.length + 1).padStart(2, '0')}`, label: proposal.label, kind }]
      : state.customReasons;
  commit({
    ...state,
    customReasons,
    proposals: state.proposals.map((p) => (p.id === id ? { ...p, status } : p)),
  });
  logAudit('cause.review', `cause ${proposal.label}`, status);
}

/** An operator flagged a missing cause from the mobile app. */
export function proposeCause(label: string, post: string, by: string) {
  if (!label.trim()) return;
  commit({
    ...state,
    proposals: [
      {
        id: `p-${Date.now()}`,
        label: label.trim(),
        post,
        by,
        at: new Date().toTimeString().slice(0, 5),
        status: 'pending',
      },
      ...state.proposals,
    ],
  });
  logAudit('cause.propose', `cause ${label.trim()}`, post, by);
}

/** BL-026 — remember how often a cause is used, to sort the operator grid. */
export function trackCauseUsage(code: string) {
  commit({ ...state, causeUsage: { ...state.causeUsage, [code]: (state.causeUsage[code] ?? 0) + 1 } });
}

/* ------------------------------------------------------------------ */
/* Actions — users (BL-012 / BL-013 / BL-015)                          */
/* ------------------------------------------------------------------ */

const newPin = () => String(Math.floor(1000 + Math.random() * 9000));

export function addUser(name: string, role: RoleKey, interim: boolean) {
  if (!name.trim()) return;
  const id = `usr-${Date.now()}`;
  commit({
    ...state,
    users: [
      ...state.users,
      { id, name: name.trim(), code: `EMP-${100 + state.users.length}`, role, active: true, interim, pin: newPin(), scopeLines: [] },
    ],
  });
  logAudit('user.create', `user ${name.trim()}`, role);
}

export function toggleUserActive(id: string) {
  const user = state.users.find((u) => u.id === id);
  commit({ ...state, users: state.users.map((u) => (u.id === id ? { ...u, active: !u.active } : u)) });
  if (user) logAudit('user.toggle', `user ${user.name}`, user.active ? 'deactivated' : 'reactivated');
}

/** BL-012 — restrict a console account to a set of lines (empty = whole site). */
export function setUserScope(id: string, scopeLines: string[]) {
  const user = state.users.find((u) => u.id === id);
  commit({ ...state, users: state.users.map((u) => (u.id === id ? { ...u, scopeLines } : u)) });
  if (user) logAudit('user.role', `user ${user.name}`, `scope: ${scopeLines.length ? scopeLines.join(', ') : 'site'}`);
}

export function setUserRole(id: string, role: RoleKey) {
  const user = state.users.find((u) => u.id === id);
  commit({ ...state, users: state.users.map((u) => (u.id === id ? { ...u, role } : u)) });
  if (user) logAudit('user.role', `user ${user.name}`, role);
}

export function regeneratePin(id: string) {
  const user = state.users.find((u) => u.id === id);
  commit({ ...state, users: state.users.map((u) => (u.id === id ? { ...u, pin: newPin() } : u)) });
  if (user) logAudit('user.pin', `user ${user.name}`, 'one-shot PIN regenerated');
}

/* ------------------------------------------------------------------ */
/* Actions — equipment (BL-002) + critical posts (BL-001)              */
/* ------------------------------------------------------------------ */

export function upsertEquipment(row: EquipmentRow) {
  if (!row.code.trim() || !row.post.trim()) return;
  const code = row.code.trim().toUpperCase();
  const clean: EquipmentRow = { ...row, code, post: row.post.trim().toUpperCase(), partsPerCycle: Math.max(1, row.partsPerCycle || 1) };
  const exists = state.equipment.some((e) => e.code === code);
  commit({
    ...state,
    equipment: exists
      ? state.equipment.map((e) => (e.code === code ? clean : e))
      : [...state.equipment, clean],
  });
  logAudit(exists ? 'equipment.update' : 'equipment.create', `equipment ${code}`, `${clean.kind} · ${clean.post}`);
}

export function removeEquipment(code: string) {
  commit({ ...state, equipment: state.equipment.filter((e) => e.code !== code) });
  logAudit('equipment.delete', `equipment ${code}`);
}

export function togglePostCritical(post: string) {
  const on = state.criticalPosts.includes(post);
  commit({
    ...state,
    criticalPosts: on ? state.criticalPosts.filter((p) => p !== post) : [...state.criticalPosts, post],
  });
  logAudit('post.critical', `post ${post}`, on ? 'cleared' : 'flagged critical');
}

/** Operator sign-in check (BL-014) — matricule + one-shot PIN. */
export function verifyPin(code: string, pin: string): UserRow | null {
  const user = state.users.find((u) => u.code.toLowerCase() === code.trim().toLowerCase());
  if (!user || !user.active) return null;
  if (!user.pin || user.pin !== pin) return null;
  return user;
}

/** BL-043 — persist the hand-over note; the report becomes read-only proof. */
export function signShiftReport(shift: string, note: string, by: string): ShiftSignOff {
  const row: ShiftSignOff = {
    id: `so-${Date.now()}`, shift, note: note.trim(), by, at: new Date().toISOString(),
  };
  commit({ ...state, signOffs: [row, ...state.signOffs] });
  logAudit('shift.signoff', `shift ${shift}`, `signed by ${by}`);
  return row;
}

/* ------------------------------------------------------------------ */
/* Actions — import (BL-010)                                           */
/* ------------------------------------------------------------------ */

export function applyImport(dataset: string, file: string, rows: Record<string, string>[]): number {
  const at = new Date().toISOString();
  let next: RefState = { ...state, imports: [{ dataset, file, rows: rows.length, at }, ...state.imports] };

  const get = (row: Record<string, string>, col: string) => {
    const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '');
    const found = Object.keys(row).find((k) => norm(k) === norm(col));
    return found ? String(row[found] ?? '').trim() : '';
  };

  if (dataset === 'products') {
    // Idempotent upsert on the reference.
    const byRef = new Map(next.products.map((p) => [p.ref, p]));
    rows.forEach((r) => {
      const ref = get(r, 'ref');
      if (!ref) return;
      byRef.set(ref, {
        ref,
        label: get(r, 'label') || ref,
        customer: get(r, 'customer'),
        internalCode: get(r, 'internalcode') || get(r, 'internal code') || undefined,
      });
    });
    next = { ...next, products: [...byRef.values()] };
  }

  if (dataset === 'causes') {
    const byCode = new Map(next.customReasons.map((c) => [c.code, c]));
    rows.forEach((r) => {
      const code = get(r, 'code');
      if (!code) return;
      const kind = (get(r, 'kind') || 'technical') as EventKind;
      byCode.set(code, { code, label: get(r, 'label') || code, kind });
    });
    next = { ...next, customReasons: [...byCode.values()] };
  }

  if (dataset === 'equipment') {
    const byCode = new Map(next.equipment.map((e) => [e.code, e]));
    rows.forEach((r) => {
      const code = get(r, 'code').toUpperCase();
      if (!code) return;
      byCode.set(code, {
        code,
        kind: (get(r, 'kind') === 'mould' ? 'mould' : 'machine'),
        post: get(r, 'post').toUpperCase(),
        model: get(r, 'model') || code,
        partsPerCycle: Number(get(r, 'partspercycle')) || 1,
      });
    });
    next = { ...next, equipment: [...byCode.values()] };
  }

  commit(next);
  logAudit('import.apply', `import ${dataset}`, `${file} · ${rows.length} rows`);
  return rows.length;
}

/* ------------------------------------------------------------------ */
/* BL-011 — setup completeness, computed from the live referentials    */
/* ------------------------------------------------------------------ */

export interface CompletenessRow { key: string; pct: number; detail: string }

export function completeness(s: RefState = state): CompletenessRow[] {
  const postsWithLine = POSTS.filter((p) => p.lineKey).length;
  const productsNamed = s.products.filter((p) => p.label && p.customer).length;
  const refsWithCadence = s.products.filter((p) => s.cadences.some((c) => c.ref === p.ref)).length;
  const reasons = [...STOP_REASONS.map((r) => r.code), ...s.customReasons.map((r) => r.code)];
  const reasonsMapped = [...STOP_REASONS, ...s.customReasons].filter((r) => r.kind).length;
  const shiftsCovered = s.shifts.filter((x) => x.active && shiftOpenMin(x) > 0).length;

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

  return [
    { key: 'web.ref.hierarchy', pct: pct(postsWithLine, POSTS.length), detail: `${postsWithLine}/${POSTS.length}` },
    { key: 'web.ref.completeness.products', pct: pct(productsNamed, s.products.length), detail: `${productsNamed}/${s.products.length}` },
    { key: 'web.ref.completeness.cadences', pct: pct(refsWithCadence, s.products.length), detail: `${refsWithCadence}/${s.products.length}` },
    { key: 'web.ref.stopReasons', pct: pct(reasonsMapped, reasons.length), detail: `${reasonsMapped}/${reasons.length}` },
    { key: 'web.ref.completeness.calendars', pct: pct(shiftsCovered, 3), detail: `${shiftsCovered}/3` },
  ];
}

/* ------------------------------------------------------------------ */
/* Actions — cause tree (BL-007)                                       */
/* ------------------------------------------------------------------ */

export function causeLabelOf(n: CauseNode): string {
  return n.label ?? n.labelKey ?? n.code;
}

/** Create or update a level-1 family (service mapping + criticality). */
export function upsertCause(input: {
  code: string; label: string; kind: EventKind; criticality: CauseNode['criticality'];
}) {
  const code = input.code.trim().toUpperCase();
  if (!code || !input.label.trim()) return;
  const exists = state.causeTree.some((c) => c.code === code);
  const next: CauseNode = exists
    ? { ...state.causeTree.find((c) => c.code === code)!, label: input.label.trim(), labelKey: undefined, kind: input.kind, criticality: input.criticality }
    : { code, label: input.label.trim(), kind: input.kind, criticality: input.criticality, children: [], active: true };
  commit({
    ...state,
    causeTree: exists ? state.causeTree.map((c) => (c.code === code ? next : c)) : [...state.causeTree, next],
  });
  logAudit(exists ? 'cause.update' : 'cause.create', `cause ${code}`, `${input.kind} · ${input.criticality}`);
}

/** Re-route an existing family to another service (BL-007 mapping). */
export function setCauseKind(code: string, kind: EventKind) {
  commit({ ...state, causeTree: state.causeTree.map((c) => (c.code === code ? { ...c, kind } : c)) });
  logAudit('cause.update', `cause ${code}`, kind);
}

export function setCauseCriticality(code: string, criticality: CauseNode['criticality']) {
  commit({ ...state, causeTree: state.causeTree.map((c) => (c.code === code ? { ...c, criticality } : c)) });
  logAudit('cause.update', `cause ${code}`, criticality);
}

export function toggleCauseActive(code: string) {
  const on = state.causeTree.find((c) => c.code === code)?.active;
  commit({ ...state, causeTree: state.causeTree.map((c) => (c.code === code ? { ...c, active: !c.active } : c)) });
  logAudit('cause.update', `cause ${code}`, on ? 'disabled' : 'enabled');
}

export function addCauseChild(parent: string, label: string) {
  if (!label.trim()) return;
  commit({
    ...state,
    causeTree: state.causeTree.map((c) =>
      c.code === parent
        ? { ...c, children: [...c.children, { code: `${parent}.${c.children.length + 1}`, label: label.trim() }] }
        : c,
    ),
  });
  logAudit('cause.create', `cause ${parent}`, `detail: ${label.trim()}`);
}

export function removeCauseChild(parent: string, code: string) {
  commit({
    ...state,
    causeTree: state.causeTree.map((c) =>
      c.code === parent ? { ...c, children: c.children.filter((x) => x.code !== code) } : c,
    ),
  });
  logAudit('cause.update', `cause ${parent}`, `detail removed: ${code}`);
}

export function removeCause(code: string) {
  commit({ ...state, causeTree: state.causeTree.filter((c) => c.code !== code) });
  logAudit('cause.delete', `cause ${code}`);
}

/* ------------------------------------------------------------------ */
/* Actions — references / products (BL-003)                            */
/* ------------------------------------------------------------------ */

export function upsertProduct(row: ProductRow) {
  const ref = row.ref.trim().toUpperCase();
  if (!ref) return;
  const exists = state.products.some((p) => p.ref === ref);
  const clean: ProductRow = {
    ref,
    label: row.label.trim() || ref,
    customer: row.customer.trim(),
    internalCode: row.internalCode?.trim() || undefined,
  };
  commit({
    ...state,
    products: exists ? state.products.map((p) => (p.ref === ref ? clean : p)) : [...state.products, clean],
  });
  logAudit(exists ? 'product.update' : 'product.create', `reference ${ref}`, clean.customer);
}

export function removeProduct(ref: string) {
  commit({ ...state, products: state.products.filter((p) => p.ref !== ref) });
  logAudit('product.delete', `reference ${ref}`);
}

/* ------------------------------------------------------------------ */
/* Actions — shift calendars (BL-009)                                  */
/* ------------------------------------------------------------------ */

/** Gross span of a shift in minutes (handles shifts crossing midnight). */
export function shiftSpanMin(s: Pick<ShiftRow, 'start' | 'end'>): number {
  const min = (v: string) => {
    const [h, m] = v.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const diff = min(s.end) - min(s.start);
  return diff > 0 ? diff : diff + 1440;
}

/** Theoretical opening time = span − deducted breaks (BL-009, feeds the OEE). */
export function shiftOpenMin(s: ShiftRow): number {
  return Math.max(0, shiftSpanMin(s) - Math.max(0, s.breakMinutes || 0));
}

export function upsertShift(row: ShiftRow) {
  const code = row.code.trim().toLowerCase();
  if (!code || !row.name.trim()) return;
  const clean: ShiftRow = {
    ...row,
    code,
    name: row.name.trim(),
    breakMinutes: Math.max(0, Math.round(row.breakMinutes || 0)),
  };
  const exists = state.shifts.some((s) => s.code === code);
  commit({
    ...state,
    shifts: exists ? state.shifts.map((s) => (s.code === code ? clean : s)) : [...state.shifts, clean],
  });
  logAudit(exists ? 'shift.update' : 'shift.create', `shift ${code}`,
    `${clean.start}–${clean.end} · ${clean.breakMinutes} min pause`);
}

export function removeShift(code: string) {
  commit({ ...state, shifts: state.shifts.filter((s) => s.code !== code) });
  logAudit('shift.delete', `shift ${code}`);
}

/** Total theoretical opening time of the active calendars, in minutes / day. */
export function dailyOpenMin(s: RefState = state): number {
  return s.shifts.filter((x) => x.active).reduce((sum, x) => sum + shiftOpenMin(x), 0);
}
