/**
 * Shared shop-floor event store.
 *
 * The demo dataset in `./demo` is the seed; every user action (take,
 * advance, ETA, close) is stored here as an override so that the web
 * alerts queue, the Andon wallboard and the mobile intervention inbox
 * all stay in sync. Row shapes still match `db/migrations/005_*`.
 */

import { useSyncExternalStore } from 'react';
import { EVENTS, EVENT_STAGES, type EventKind, type EventStage, type ShopEvent } from './demo';
import { logAudit } from './auditStore';

export interface EventOverride {
  stage?: EventStage;
  assignee?: string;
  etaMin?: number;
  /** BL-034 — manager acknowledgement ("Vu") on a critical alert. */
  acknowledged?: boolean;
  /** BL-033 — escalation level: 0 none, 1 level one, 2 level two. */
  escalation?: number;
  /** BL-031 — team leader requalification re-routes the event to another service. */
  kind?: EventKind;
  /** Cause observed on site when the intervention is closed (code or free text). */
  resolvedCause?: string;
  /** Wall-clock declaration time — lets the engine measure the SLA precisely. */
  declaredTs?: number;
  /** Set by the automatic engine, so the UI can tell auto from manual escalation. */
  autoEscalated?: boolean;
}

/** Signed-in responder used when an event is taken from the UI. */
const CURRENT_RESPONDER = 'Karim T.';

/** SLA response target per service, in minutes (mirrors the reports page). */
const SLA_TARGET_MIN: Record<EventKind, number> = {
  technical: 5, quality: 10, material: 10, changeover: 10,
};

/** An event raised live by the operator app (linked to its stop entry). */
export interface LiveEvent extends ShopEvent {
  stopId?: string;
}

interface Persisted {
  overrides: Record<string, EventOverride>;
  live: LiveEvent[];
  seq: number;
  /** BL-032 — responders who declared themselves busy; the engine skips them. */
  busy: string[];
}

const KEY = 'oas.events.v1';
const EMPTY: Persisted = { overrides: {}, live: [], seq: 0, busy: [] };

function read(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Persisted>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

let db: Persisted = typeof window === 'undefined' ? EMPTY : read();
const overrides = db.overrides;
const listeners = new Set<() => void>();

let snapshot: ShopEvent[] = [];

function rebuild() {
  db = { ...db, overrides };
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* private mode — keep the in-memory copy */
  }
  snapshot = [
    ...db.live.map((e) => ({ ...e, ...overrides[e.id] })),
    ...EVENTS.map((e) => ({ ...e, ...overrides[e.id] })),
  ];
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const getSnapshot = () => snapshot;

rebuild();

/**
 * Raise a new event from an operator declaration — this is what makes the
 * mobile stop show up instantly in the alerts queue, the Andon wallboard
 * and the shop-floor map.
 */
export function addEvent(input: {
  post: string;
  lineKey: string;
  kind: EventKind;
  causeKey: string;
  stopId?: string;
}): LiveEvent {
  const seq = db.seq + 1;
  const now = new Date();
  const event: LiveEvent = {
    id: `live-${seq}`,
    ref: `EVT-${2000 + seq}`,
    post: input.post,
    lineKey: input.lineKey,
    kind: input.kind,
    causeKey: input.causeKey,
    stage: 'declared',
    declaredAt: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    slaLeftMin: SLA_TARGET_MIN[input.kind],
    stopId: input.stopId,
  };
  overrides[event.id] = { ...overrides[event.id], declaredTs: now.getTime() };
  db = { ...db, seq, live: [event, ...db.live] };
  rebuild();
  return event;
}

/** The operator closed the stop on the machine — resolve the matching event. */
export function resolveStopEvent(stopId: string) {
  const target = db.live.find((e) => e.stopId === stopId);
  if (!target) return;
  patch(target.id, { stage: 'resolved' });
}

/** Live event list — seed data merged with local actions. */
export function useEvents(): ShopEvent[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function getEvent(id: string): ShopEvent | undefined {
  return snapshot.find((e) => e.id === id);
}

export function etaOf(id: string): number | undefined {
  return overrides[id]?.etaMin;
}

function patch(id: string, next: EventOverride) {
  overrides[id] = { ...overrides[id], ...next };
  rebuild();
}

const stageIndex = (s: EventStage) => EVENT_STAGES.findIndex((x) => x.key === s);

/** Assign the event to the current responder and move it to "en route". */
export function takeEvent(id: string, assignee: string = CURRENT_RESPONDER) {
  const current = getEvent(id);
  if (!current) return;
  patch(id, {
    assignee: current.assignee ?? assignee,
    stage: stageIndex(current.stage) < stageIndex('enroute') ? 'enroute' : current.stage,
  });
  logAudit('event.take', `event ${current.ref}`, assignee);
}

/** Announce an arrival time — implies the responder is on the way. */
export function setEventEta(id: string, etaMin: number, assignee: string = CURRENT_RESPONDER) {
  const current = getEvent(id);
  if (!current) return;
  patch(id, {
    etaMin,
    assignee: current.assignee ?? assignee,
    stage: stageIndex(current.stage) < stageIndex('enroute') ? 'enroute' : current.stage,
  });
}

/** Technician confirms physical arrival at the post — jumps straight to "on site". */
export function arriveOnSite(id: string, assignee: string = CURRENT_RESPONDER) {
  const current = getEvent(id);
  if (!current) return;
  if (stageIndex(current.stage) >= stageIndex('onsite')) return;
  patch(id, { assignee: current.assignee ?? assignee, stage: 'onsite' });
  logAudit('event.onsite', `event ${current.ref}`, assignee);
}

/** Push the event one step further along the circuit. */
export function advanceEvent(id: string) {
  const current = getEvent(id);
  if (!current) return;
  const next = EVENT_STAGES[Math.min(EVENT_STAGES.length - 1, stageIndex(current.stage) + 1)];
  patch(id, { stage: next.key });
  logAudit('event.advance', `event ${current.ref}`, next.key);
}

/** Close the intervention — an observed cause (picked or free text) is kept for the record. */
export function closeEvent(id: string, resolvedCause?: string) {
  patch(id, { stage: 'closed', ...(resolvedCause ? { resolvedCause } : {}) });
  logAudit('event.close', `event ${getEvent(id)?.ref ?? id}`, resolvedCause);
}

/** BL-034 — the manager acknowledges a critical alert; the timer keeps running. */
export function acknowledgeEvent(id: string) {
  patch(id, { acknowledged: true });
  logAudit('event.ack', `event ${getEvent(id)?.ref ?? id}`, 'seen');
}

/** BL-033 — raise the escalation level (1 = supervisor, 2 = production manager). */
export function escalateEvent(id: string) {
  const level = Math.min(2, (overrides[id]?.escalation ?? 0) + 1);
  patch(id, { escalation: level });
}

/** BL-031 — requalify the event, which re-routes it to the mapped service. */
export function requalifyEvent(id: string, kind: EventKind) {
  const ref = getEvent(id)?.ref ?? id;
  patch(id, { kind, stage: 'notified', assignee: undefined });
  logAudit('event.requalify', `event ${ref}`, kind);
}

export function metaOf(id: string): EventOverride {
  return overrides[id] ?? {};
}

/* ------------------------------------------------------------------ */
/* BL-031 / BL-032 / BL-033 — automatic SLA escalation engine           */
/* ------------------------------------------------------------------ */

/** How long the engine waits between two sweeps (ms). */
const ENGINE_TICK_MS = 30_000;

/** Minutes elapsed since the event was declared. */
function elapsedMinOf(e: ShopEvent): number {
  const ts = overrides[e.id]?.declaredTs;
  if (ts) return Math.max(0, Math.round((Date.now() - ts) / 60_000));
  const [h, m] = e.declaredAt.split(':').map(Number);
  if (Number.isNaN(h)) return 0;
  const at = new Date();
  at.setHours(h, m, 0, 0);
  const diff = (Date.now() - at.getTime()) / 60_000;
  return Math.max(0, Math.round(diff < 0 ? diff + 1440 : diff));
}

/** BL-032 — a responder who is already on another job is skipped by the engine. */
function setResponderBusy(name: string, busy: boolean) {
  const list = new Set(db.busy);
  if (busy) list.add(name); else list.delete(name);
  db = { ...db, busy: [...list] };
  rebuild();
  logAudit('event.busy', `responder ${name}`, busy ? 'busy' : 'available');
}

function isResponderBusy(name?: string): boolean {
  return !!name && db.busy.includes(name);
}

/**
 * BL-032 — the responder answers "occupé": the event loses its assignee and is
 * pushed one escalation level so another service member is solicited.
 */
export function declineEvent(id: string, assignee: string = CURRENT_RESPONDER) {
  const current = getEvent(id);
  if (!current) return;
  setResponderBusy(assignee, true);
  patch(id, {
    assignee: undefined,
    stage: 'notified',
    escalation: Math.min(2, (overrides[id]?.escalation ?? 0) + 1),
  });
  logAudit('event.escalate', `event ${current.ref}`, `declined by ${assignee}`);
}

/**
 * One sweep of the engine: every open event past its SLA target is escalated
 * automatically — level 1 at the target, level 2 at twice the target. An event
 * already handled on site is left alone, and an unassigned event whose only
 * responder is busy is escalated immediately instead of waiting.
 */
function runEscalationSweep(now = Date.now()): number {
  void now;
  let changed = 0;
  snapshot.forEach((e) => {
    if (e.stage === 'resolved' || e.stage === 'closed' || e.stage === 'onsite') return;
    const target = SLA_TARGET_MIN[e.kind];
    const elapsed = elapsedMinOf(e);
    const busyAssignee = isResponderBusy(e.assignee);
    const level = overrides[e.id]?.escalation ?? 0;
    const wanted =
      elapsed >= target * 2 ? 2 : elapsed >= target || busyAssignee ? 1 : 0;
    if (wanted > level) {
      overrides[e.id] = { ...overrides[e.id], escalation: wanted, autoEscalated: true };
      logAudit('event.escalate', `event ${e.ref}`, `auto level ${wanted} · ${elapsed} min`);
      changed += 1;
    }
  });
  if (changed) rebuild();
  return changed;
}

let engineTimer: number | null = null;

/** Start the background engine (idempotent). */
function startEscalationEngine() {
  if (typeof window === 'undefined' || engineTimer !== null) return;
  runEscalationSweep();
  engineTimer = window.setInterval(() => runEscalationSweep(), ENGINE_TICK_MS);
}

startEscalationEngine();
