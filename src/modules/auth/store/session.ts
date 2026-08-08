/**
 * Operator session store — QR scan-and-declare flow.
 *
 * Shapes mirror `db/migrations/005_declarations_events.sql`
 * (declarations / events), so the local queue can be pushed
 * to the backend verbatim once it is live.
 *
 * Persisted in localStorage: declarations survive app restarts and
 * offline periods (each row keeps its `occurred_at` — the time of entry).
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { POSTS, kindToState, type EventKind, type Post } from '@/oas/demo';
import { addEvent, resolveStopEvent } from '@/oas/eventStore';
import { logAudit } from '@/oas/auditStore';
import { getRefState } from '@/oas/refStore';
import { productionOrders as DB_ORDERS } from '@/oas/fixtures';

export type Shift = 'morning' | 'afternoon' | 'night';

/** Morning 06h–14h · afternoon 14h–22h · night 22h–06h. */
function getShift(date: Date = new Date()): Shift {
  const h = date.getHours();
  if (h >= 6 && h < 14) return 'morning';
  if (h >= 14 && h < 22) return 'afternoon';
  return 'night';
}

export interface OperatorSession {
  postId: string;
  postCode: string;
  lineKey: string;
  order: string;
  ref: string;
  /** parts per hour */
  cadence: number;
  /** planned quantity for the work order */
  targetQty: number;
  operator: string;
  startedAt: string;
  /** last time production was declared (or session start) */
  lastDeclaredAt: string;
  /** BL-019 — operator confirmed presence at the assigned post. */
  presenceConfirmedAt?: string | null;
  /** Shift the session was opened in — derived from the clock, not declared. */
  shift: Shift;
}

export interface DeclarationEntry {
  clientEventId: string;
  kind: 'production' | 'scrap' | 'rework';
  postCode: string;
  quantityOk: number;
  quantityNok: number;
  scrapCause: string | null;
  occurredAt: string;
  synced: boolean;
  /** BL-045 — set when the entry was corrected inside the 10-min window. */
  correctedAt?: string;
  correctionReason?: string;
  /** Who corrected it (operator himself, or a team leader from the console). */
  correctedBy?: string;
  /** Value before the correction, kept visible — a correction is never a deletion. */
  originalQty?: number;
  /** BL-025 — entry recorded while a stop was running (deferred reading). */
  deferredStopId?: string;
}

export interface StopEntry {
  clientEventId: string;
  postCode: string;
  eventType: string;
  causeCode: string;
  causeLabelKey: string;
  declaredAt: string;
  closedAt: string | null;
  synced: boolean;
  /** BL-008 — free text when the operator signals a missing cause. */
  note?: string;
}

export interface SessionState {
  session: OperatorSession | null;
  declarations: DeclarationEntry[];
  stops: StopEntry[];
}

const KEY = 'oas.operator.session.v1';
const EMPTY: SessionState = { session: null, declarations: [], stops: [] };

function read(): SessionState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    return { ...EMPTY, ...(JSON.parse(raw) as Partial<SessionState>) };
  } catch {
    return EMPTY;
  }
}

let state: SessionState = typeof window === 'undefined' ? EMPTY : read();
const listeners = new Set<() => void>();

function commit(next: SessionState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full / private mode — keep memory state */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Non-reactive read — for imperative callers (guided demo, scripts). */
export function getSessionState(): SessionState {
  return state;
}

export function useSessionState(): SessionState {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}

const uid = () =>
  (globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/* ------------------------------------------------------------------ */
/* QR payloads                                                         */
/* ------------------------------------------------------------------ */

/**
 * Accepted sticker payloads:
 *   `PO-104`  ·  `OAS:PO-104`  ·  `oas://post/PO-104`
 *   `https://…/mobile/scan?post=PO-104`
 */
export function parsePostCode(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const fromUrl = /[?&]post=([A-Za-z0-9-]+)/.exec(value)?.[1];
  const candidate =
    fromUrl ??
    /(?:oas:\/\/post\/|OAS:)?([A-Za-z]{2}-?\d{2,4})\s*$/i.exec(value)?.[1] ??
    value;
  const code = candidate.toUpperCase().replace(/^([A-Z]+)(\d)/, '$1-$2');
  return POSTS.some((p) => p.code.toUpperCase() === code) ? code : null;
}

export function findPost(code: string): Post | undefined {
  return POSTS.find((p) => p.code.toUpperCase() === code.toUpperCase());
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** Shift-conflict banner: a previous session from another shift was left open. */
export interface ShiftWarning {
  previousShift: Shift;
  previousPost: string;
  currentShift: Shift;
}

let shiftWarning: ShiftWarning | null = null;
const shiftWarningListeners = new Set<() => void>();

function setShiftWarning(w: ShiftWarning | null) {
  shiftWarning = w;
  shiftWarningListeners.forEach((l) => l());
}

function subscribeShiftWarning(l: () => void) {
  shiftWarningListeners.add(l);
  return () => shiftWarningListeners.delete(l);
}

export function useShiftWarning(): ShiftWarning | null {
  return useSyncExternalStore(subscribeShiftWarning, () => shiftWarning, () => null);
}

export function dismissShiftWarning() {
  setShiftWarning(null);
}

/**
 * Open a session for the scanned post. If a session from a *different* shift
 * was left open (previous operator forgot to end shift), the call is refused
 * once and a warning is raised — pass `force` to open anyway.
 */
export function openSession(code: string, operator = 'Amine M.', force = false): OperatorSession | null {
  const post = findPost(code);
  if (!post) return null;
  const currentShift = getShift();
  if (!force && state.session && state.session.shift !== currentShift) {
    setShiftWarning({
      previousShift: state.session.shift,
      previousPost: state.session.postCode,
      currentShift,
    });
    return null;
  }
  setShiftWarning(null);
  const now = new Date().toISOString();
  // Cadence and planned quantity come from the reference data, not hardcodes.
  const cadence = getRefState().cadences.find((c) => c.ref === post.ref)?.rate ?? 60;
  const targetQty =
    DB_ORDERS.find((o) => o.order_number === post.order)?.quantity_planned ?? 500;
  const session: OperatorSession = {
    postId: post.id,
    postCode: post.code,
    lineKey: post.lineKey,
    order: post.order,
    ref: post.ref,
    cadence,
    targetQty,
    operator,
    startedAt: now,
    lastDeclaredAt: now,
    presenceConfirmedAt: null,
    shift: currentShift,
  };
  commit({ session, declarations: [], stops: [] });
  logAudit('session.open', `post ${post.code}`, operator, operator);
  return session;
}

/**
 * BL-017 — shared tablet: hand the running session over to the next operator
 * without closing the post. The queue and the open stops stay untouched; only
 * the holder changes, and presence must be confirmed again.
 */
export function switchOperator(operator: string) {
  if (!state.session || !operator.trim()) return;
  const previous = state.session.operator;
  const now = new Date().toISOString();
  commit({
    ...state,
    session: { ...state.session, operator: operator.trim(), startedAt: now, presenceConfirmedAt: null },
  });
  logAudit('session.switch', `post ${state.session.postCode}`, `${previous} -> ${operator.trim()}`, operator.trim());
}

/** BL-019 — presence confirmation at shift start. */
export function confirmPresence() {
  if (!state.session) return;
  commit({ ...state, session: { ...state.session, presenceConfirmedAt: new Date().toISOString() } });
  logAudit('presence.confirm', `post ${state.session.postCode}`);
}

/** BL-023 — how a shift ends: relay to the next operator, or post left stopped. */
export type ClosureType = 'operator' | 'system' | 'relay' | 'post-stop';

const CLOSURE_DETAIL: Record<ClosureType, string> = {
  operator: 'closed by operator',
  system: 'system closure (shift ended)',
  relay: 'relay handover — post stays open',
  'post-stop': 'closed with the post left stopped',
};

/**
 * Close the session. `reason` records how it ended (M3 / BL-023): the operator
 * himself, a relay handover, a post left stopped, or the system when the shift
 * ended without an end-of-shift declaration.
 */
export function closeSession(reason: ClosureType = 'operator') {
  if (state.session) {
    logAudit('session.close', `post ${state.session.postCode}`, CLOSURE_DETAIL[reason], state.session.operator);
  }
  // A relay keeps the post session alive for the incoming operator: only the
  // holder is cleared, the queue and the open stops stay in place.
  if (reason === 'relay' && state.session) {
    commit({ ...state, session: { ...state.session, presenceConfirmedAt: null } });
    return;
  }
  commit(EMPTY);
}

/* ------------------------------------------------------------------ */
/* System closure + declaration reminder (M3 / M4)                      */
/* ------------------------------------------------------------------ */

/** Minutes without a production entry before the app nags the operator. */
export const DECLARATION_REMINDER_MIN = 30;

/** Grace period after the shift boundary before the system closes a session. */
const SYSTEM_CLOSE_GRACE_MIN = 15;

/** Was the session opened in a shift that is now over? */
function shiftEndedFor(s: SessionState = state, now = new Date()): boolean {
  if (!s.session) return false;
  if (s.session.shift === getShift(now)) return false;
  const openMin = (now.getTime() - Date.parse(s.session.startedAt)) / 60_000;
  return openMin > SYSTEM_CLOSE_GRACE_MIN;
}

/**
 * Close a session the operator left open after his shift ended — the stop, if
 * any, is closed too so the post does not stay red forever.
 */
function autoCloseEndedShift(): boolean {
  if (!shiftEndedFor()) return false;
  state.stops.filter((x) => !x.closedAt).forEach((x) => closeStop(x.clientEventId));
  closeSession('system');
  return true;
}

/** Minutes overdue on the periodic production reading (0 = nothing due). */
function reminderOverdueMin(s: SessionState = state, now = Date.now()): number {
  if (!s.session) return 0;
  const since = Math.floor((now - Date.parse(s.session.lastDeclaredAt)) / 60_000);
  return since >= DECLARATION_REMINDER_MIN ? since : 0;
}

/** Live reminder + system-closure watcher, ticked once a minute. */
export function useDeclarationReminder(): number {
  const s = useSessionState();
  const [, force] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      autoCloseEndedShift();
      force((n) => n + 1);
    }, 60_000);
    autoCloseEndedShift();
    return () => window.clearInterval(id);
  }, []);
  return reminderOverdueMin(s);
}

export function declareProduction(quantityOk: number, quantityNok: number, scrapCause: string | null = null) {
  if (!state.session) return;
  const now = new Date().toISOString();
  // BL-025 — a reading entered while a stop is running is flagged as deferred.
  const openStop = state.stops.find((x) => !x.closedAt) ?? null;
  const deferredStopId = openStop?.clientEventId;
  const rows: DeclarationEntry[] = [];
  if (quantityOk > 0) {
    rows.push({
      clientEventId: uid(), kind: 'production', postCode: state.session.postCode,
      quantityOk, quantityNok: 0, scrapCause: null, occurredAt: now, synced: false, deferredStopId,
    });
  }
  if (quantityNok > 0) {
    rows.push({
      clientEventId: uid(), kind: 'scrap', postCode: state.session.postCode,
      quantityOk: 0, quantityNok, scrapCause, occurredAt: now, synced: false, deferredStopId,
    });
  }
  if (!rows.length) return;
  commit({
    ...state,
    session: { ...state.session, lastDeclaredAt: now },
    declarations: [...rows, ...state.declarations],
  });
  logAudit(
    'declaration.create',
    `post ${state.session.postCode}`,
    `OK ${quantityOk} · NOK ${quantityNok}${scrapCause ? ` (${scrapCause})` : ''}`,
    state.session.operator,
  );
}

const CORRECTION_WINDOW_MIN = 10;

/** BL-045 — a declaration may be corrected (with a reason) for 10 minutes. */
export function isCorrectable(d: DeclarationEntry, now = Date.now()): boolean {
  return (now - Date.parse(d.occurredAt)) / 60_000 <= CORRECTION_WINDOW_MIN;
}

export function correctDeclaration(
  clientEventId: string, quantityOk: number, quantityNok: number, reason: string, by?: string,
) {
  const target = state.declarations.find((d) => d.clientEventId === clientEventId);
  commit({
    ...state,
    declarations: state.declarations.map((d) =>
      d.clientEventId === clientEventId
        ? {
            ...d,
            quantityOk: d.kind === 'scrap' ? 0 : quantityOk,
            quantityNok: d.kind === 'scrap' ? quantityNok : 0,
            correctedAt: new Date().toISOString(),
            correctionReason: reason,
            correctedBy: by ?? state.session?.operator ?? 'operator',
            originalQty: d.originalQty ?? (d.kind === 'scrap' ? d.quantityNok : d.quantityOk),
            synced: false,
          }
        : d,
    ),
  });
  if (target) {
    logAudit(
      'declaration.correct',
      `declaration ${clientEventId.slice(0, 8)}`,
      `${target.kind === 'scrap' ? target.quantityNok : target.quantityOk} -> ${target.kind === 'scrap' ? quantityNok : quantityOk} · ${reason}`,
      by,
    );
  }
}

export function declareStop(causeCode: string, causeLabelKey: string, eventType: string, note?: string) {
  if (!state.session) return;
  const stop: StopEntry = {
    clientEventId: uid(),
    postCode: state.session.postCode,
    eventType,
    causeCode,
    causeLabelKey,
    declaredAt: new Date().toISOString(),
    closedAt: null,
    synced: false,
    note,
  };
  commit({ ...state, stops: [stop, ...state.stops] });
  // Keep the supervision side in sync: a stop on the machine is an event in
  // the circuit (alerts queue, Andon wallboard, shop-floor map).
  const kind = (eventType in kindToState ? eventType : 'technical') as EventKind;
  addEvent({
    post: state.session.postCode,
    lineKey: state.session.lineKey,
    kind,
    causeKey: causeLabelKey,
    stopId: stop.clientEventId,
  });
  logAudit('stop.open', `post ${state.session.postCode}`, `${causeCode}${note ? ` · ${note}` : ''}`);
}

/**
 * Flush the offline queue: mark every pending declaration / stop as synced.
 * Front-end only for now — swap the body for the API push once the backend
 * is wired; the row shapes already match the server tables.
 */
function syncPending(): number {
  const pending =
    state.declarations.filter((d) => !d.synced).length +
    state.stops.filter((s) => !s.synced).length;
  if (!pending) return 0;
  commit({
    ...state,
    declarations: state.declarations.map((d) => (d.synced ? d : { ...d, synced: true })),
    stops: state.stops.map((s) => (s.synced ? s : { ...s, synced: true })),
  });
  logAudit('queue.sync', 'offline queue', `${pending} rows flushed`);
  return pending;
}

/* ------------------------------------------------------------------ */
/* Connectivity + simulated async sync                                 */
/* ------------------------------------------------------------------ */

export type SyncStatus = 'idle' | 'syncing' | 'error';

let online = typeof navigator === 'undefined' ? true : navigator.onLine;
let syncStatus: SyncStatus = 'idle';
const connListeners = new Set<() => void>();
const statusListeners = new Set<() => void>();

function setOnline(v: boolean) {
  if (online === v) return;
  online = v;
  connListeners.forEach((l) => l());
}

function setSyncStatus(v: SyncStatus) {
  syncStatus = v;
  statusListeners.forEach((l) => l());
}

/** Live connectivity flag — backed by `navigator.onLine` + the browser events. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (l) => {
      connListeners.add(l);
      return () => connListeners.delete(l);
    },
    () => online,
    () => true,
  );
}

/** Current state of the simulated background sync (`idle` / `syncing` / `error`). */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    () => syncStatus,
    () => 'idle',
  );
}

let flushInFlight: Promise<void> | null = null;

function pendingCount(): number {
  return state.declarations.filter((d) => !d.synced).length + state.stops.filter((s) => !s.synced).length;
}

function attemptFlush(tryNo: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(() => {
      // Simulated flaky network: fails a bit on the first tries, then gives up
      // gracefully after a few retries rather than spinning forever.
      const offline = !online;
      const flaky = tryNo < 3 && Math.random() < 0.2;
      if (offline || flaky) {
        if (offline || tryNo >= 3) {
          setSyncStatus('error');
          resolve();
          return;
        }
        attemptFlush(tryNo + 1).then(resolve);
        return;
      }
      syncPending();
      setSyncStatus('idle');
      resolve();
    }, 500 + tryNo * 350);
  });
}

/**
 * Simulated async flush: pending -> syncing -> synced, with latency and
 * automatic retry on (simulated) failure. Safe to call repeatedly — a flush
 * already in flight is reused instead of stacking timers.
 */
export function flushPending(): Promise<void> {
  if (!pendingCount()) {
    setSyncStatus('idle');
    return Promise.resolve();
  }
  if (flushInFlight) return flushInFlight;
  if (!online) {
    setSyncStatus('error');
    return Promise.resolve();
  }
  setSyncStatus('syncing');
  flushInFlight = attemptFlush(1).finally(() => {
    flushInFlight = null;
  });
  return flushInFlight;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    setOnline(true);
    void flushPending();
  });
  window.addEventListener('offline', () => {
    setOnline(false);
    setSyncStatus('error');
  });
}

export function closeStop(clientEventId: string) {
  commit({
    ...state,
    stops: state.stops.map((s) =>
      s.clientEventId === clientEventId ? { ...s, closedAt: new Date().toISOString() } : s,
    ),
  });
  resolveStopEvent(clientEventId);
  logAudit('stop.close', `stop ${clientEventId.slice(0, 8)}`);
}

/* ------------------------------------------------------------------ */
/* Derived metrics — everything the system can compute by itself       */
/* ------------------------------------------------------------------ */

export interface SessionMetrics {
  totalOk: number;
  totalNok: number;
  qualityRate: number | null;
  /** minutes since session start */
  elapsedMin: number;
  /** minutes lost to stops (closed + running) */
  stopMin: number;
  /** minutes since last production declaration */
  sinceLastMin: number;
  /** parts the cadence says should have been made since the last declaration */
  suggestedQty: number;
  progressPct: number;
  openStop: StopEntry | null;
  pendingSync: number;
}

const minutesBetween = (from: string, to: number) =>
  Math.max(0, Math.round((to - Date.parse(from)) / 60_000));

export function computeMetrics(s: SessionState, now = Date.now()): SessionMetrics {
  const totalOk = s.declarations.reduce((a, d) => a + d.quantityOk, 0);
  const totalNok = s.declarations.reduce((a, d) => a + d.quantityNok, 0);
  const openStop = s.stops.find((x) => !x.closedAt) ?? null;
  const stopMin = s.stops.reduce(
    (a, x) => a + minutesBetween(x.declaredAt, x.closedAt ? Date.parse(x.closedAt) : now),
    0,
  );
  const elapsedMin = s.session ? minutesBetween(s.session.startedAt, now) : 0;
  const sinceLastMin = s.session ? minutesBetween(s.session.lastDeclaredAt, now) : 0;
  const runMin = Math.max(0, sinceLastMin - (openStop ? minutesBetween(openStop.declaredAt, now) : 0));
  const cadence = s.session?.cadence ?? 0;
  return {
    totalOk,
    totalNok,
    qualityRate: totalOk + totalNok === 0 ? null : Math.round((totalOk / (totalOk + totalNok)) * 100),
    elapsedMin,
    stopMin,
    sinceLastMin,
    suggestedQty: Math.max(0, Math.round((runMin / 60) * cadence)),
    progressPct: s.session ? Math.min(100, Math.round((totalOk / s.session.targetQty) * 100)) : 0,
    openStop,
    pendingSync: s.declarations.filter((d) => !d.synced).length + s.stops.filter((x) => !x.synced).length,
  };
}
