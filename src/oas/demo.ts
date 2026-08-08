import {
  Activity, PackageSearch, Repeat, Wrench, ShieldAlert, CircleDashed,
  type LucideIcon,
} from 'lucide-react';

/**
 * All human-readable labels below are i18n *keys* (see `src/i18n/translations.ts`).
 * Components resolve them with `useT()(labelKey)`; the raw string is never rendered.
 */

/** The 6 machine states — the only chromatic system in the product. */
export type MachineState =
  | 'production'
  | 'material'
  | 'changeover'
  | 'technical'
  | 'quality'
  | 'idle';

export interface StateMeta {
  key: MachineState;
  labelKey: string;
  icon: LucideIcon;
  /** Tailwind color token suffix -> text-state-production etc. */
  token: string;
}

export const STATES: Record<MachineState, StateMeta> = {
  production: { key: 'production', labelKey: 'state.production', icon: Activity,      token: 'production' },
  material:   { key: 'material',   labelKey: 'state.material',   icon: PackageSearch, token: 'material' },
  changeover: { key: 'changeover', labelKey: 'state.changeover', icon: Repeat,        token: 'changeover' },
  technical:  { key: 'technical',  labelKey: 'state.technical',  icon: Wrench,        token: 'technical' },
  quality:    { key: 'quality',    labelKey: 'state.quality',    icon: ShieldAlert,   token: 'quality' },
  idle:       { key: 'idle',       labelKey: 'state.idle',       icon: CircleDashed,  token: 'idle' },
};

export interface Post {
  id: string;
  code: string;
  /** Line i18n key — one of `line.A|B|C`. */
  lineKey: string;
  state: MachineState;
  ref: string;
  order: string;
  operator?: string;
  isMine?: boolean;
  sinceMin: number;
}

/** Ordered line keys — index into i18n dict via `line.<code>`. */
export const LINE_KEYS = ['line.A', 'line.B', 'line.C'] as const;

// View models are derived from backend-shaped fixtures in `./fixtures.ts`.
// The seeded rows there match the SQL schema in `OAS/db/migrations/*.sql`
// column-for-column, so switching to Supabase later is a query change only.
import {
  posts as DB_POSTS, postStates as DB_POST_STATES, productionOrders as DB_ORDERS,
  products as DB_PRODUCTS, profiles as DB_PROFILES, lines as DB_LINES,
  dbPostStateToUi,
} from './fixtures';

export const POSTS: Post[] = DB_POSTS.map((p, i) => {
  const st = DB_POST_STATES.find((s) => s.post_id === p.id)!;
  const order = DB_ORDERS[i];
  const product = DB_PRODUCTS.find((pr) => pr.id === order?.product_id);
  const lineIdx = DB_LINES.findIndex((l) => l.id === p.line_id);
  const state = dbPostStateToUi(st.state);
  const sinceMin = Math.max(0, Math.round((Date.now() - Date.parse(st.since)) / 60_000));
  return {
    id: p.id,
    code: p.code,
    lineKey: LINE_KEYS[lineIdx % LINE_KEYS.length],
    state,
    ref: product?.reference ?? `REF-${4021 + (i % 6)}`,
    order: order?.order_number ?? `OF-2026-${880 + i}`,
    operator: state === 'idle' ? undefined : DB_PROFILES[i % DB_PROFILES.length].full_name,
    isMine: i === 3,
    sinceMin,
  };
});

export type EventKind = 'technical' | 'quality' | 'material' | 'changeover';
export type EventStage = 'declared' | 'notified' | 'enroute' | 'onsite' | 'resolved' | 'closed';

export interface ShopEvent {
  id: string;
  ref: string;
  post: string;
  lineKey: string;
  kind: EventKind;
  /** Cause i18n key — one of `cause.*`. */
  causeKey: string;
  stage: EventStage;
  declaredAt: string;
  /** Minutes remaining before the SLA breach; negative = breached. */
  slaLeftMin: number;
  assignee?: string;
}

export const EVENT_STAGES: { key: EventStage; labelKey: string }[] = [
  { key: 'declared', labelKey: 'stage.declared' },
  { key: 'notified', labelKey: 'stage.notified' },
  { key: 'enroute',  labelKey: 'stage.enroute' },
  { key: 'onsite',   labelKey: 'stage.onsite' },
  { key: 'resolved', labelKey: 'stage.resolved' },
  { key: 'closed',   labelKey: 'stage.closed' },
];

export const EVENTS: ShopEvent[] = [
  { id: 'e1', ref: 'EVT-1042', post: 'PO-103', lineKey: 'line.C', kind: 'technical',  causeKey: 'cause.pneumatic', stage: 'enroute',  declaredAt: '10:32', slaLeftMin:  4, assignee: 'Karim T.' },
  { id: 'e2', ref: 'EVT-1043', post: 'PO-107', lineKey: 'line.A', kind: 'quality',    causeKey: 'cause.aspect',    stage: 'declared', declaredAt: '10:41', slaLeftMin: -2 },
  { id: 'e3', ref: 'EVT-1044', post: 'PO-105', lineKey: 'line.B', kind: 'material',   causeKey: 'cause.rupture',   stage: 'notified', declaredAt: '10:47', slaLeftMin:  9 },
  { id: 'e4', ref: 'EVT-1045', post: 'PO-108', lineKey: 'line.B', kind: 'changeover', causeKey: 'cause.passage',   stage: 'onsite',   declaredAt: '10:52', slaLeftMin: 12, assignee: 'Sonia B.' },
  { id: 'e5', ref: 'EVT-1046', post: 'PO-113', lineKey: 'line.A', kind: 'material',   causeKey: 'cause.empty',     stage: 'resolved', declaredAt: '09:58', slaLeftMin:  0, assignee: 'Amine M.' },
];

export interface StopReason {
  code: string;
  labelKey: string;
  kind: EventKind;
}

export const STOP_REASONS: StopReason[] = [
  { code: 'MP-01', labelKey: 'reason.MP-01', kind: 'material'   },
  { code: 'TC-01', labelKey: 'reason.TC-01', kind: 'technical'  },
  { code: 'TC-02', labelKey: 'reason.TC-02', kind: 'technical'  },
  { code: 'QU-01', labelKey: 'reason.QU-01', kind: 'quality'    },
  { code: 'CS-01', labelKey: 'reason.CS-01', kind: 'changeover' },
  { code: 'TC-03', labelKey: 'reason.TC-03', kind: 'technical'  },
];

/** KPI demo — TRS decomposition. `cadenceKnown: false` triggers TRS-lite (PC-3). */
export const KPI = {
  trs: 68,
  availability: 84,
  performance: 87,
  quality: 93,
  cadenceKnown: true,
  producedOk: 1284,
  producedNok: 96,
  stopsCount: 17,
  stopMinutes: 143,
  mttrMin: 11,
};

export const TRS_TREND = [
  { label: 'L', value: 61 }, { label: 'M', value: 66 }, { label: 'M', value: 72 },
  { label: 'J', value: 64 }, { label: 'V', value: 70 }, { label: 'S', value: 58 },
  { label: 'D', value: 68 },
];

export const PARETO = [
  { causeKey: 'cause.pneumatic', minutes: 62, kind: 'technical'  as EventKind },
  { causeKey: 'reason.MP-01',    minutes: 41, kind: 'material'   as EventKind },
  { causeKey: 'reason.CS-01',    minutes: 24, kind: 'changeover' as EventKind },
  { causeKey: 'reason.QU-01',    minutes: 11, kind: 'quality'    as EventKind },
  { causeKey: 'reason.TC-02',    minutes:  5, kind: 'technical'  as EventKind },
];

export const LINE_COMPARISON = [
  { lineKey: 'line.A', trs: 74, stops: 5, scrap: 1.2 },
  { lineKey: 'line.B', trs: 63, stops: 8, scrap: 2.8 },
  { lineKey: 'line.C', trs: 71, stops: 4, scrap: 0.9 },
];

export const kindToState: Record<EventKind, MachineState> = {
  technical:  'technical',
  quality:    'quality',
  material:   'material',
  changeover: 'changeover',
};
