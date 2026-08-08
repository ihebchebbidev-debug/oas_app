/**
 * Cross-surface derived state — the glue that keeps every screen telling the
 * same story.
 *
 * The seed dataset (`./demo`) is the "history" of the shift. On top of it we
 * fold in everything the user actually does in the prototype:
 *   · operator declarations / stops (mobile session store)
 *   · live events raised from those stops + manager actions (event store)
 *   · the published assignment board (assignment store)
 *
 * So a stop declared on the phone lowers availability on the dashboard,
 * turns the post red on the shop-floor map and the Andon wall, adds minutes
 * to the Pareto, and shows up in the alerts queue — all from one source.
 */

import {
  KPI, LINE_COMPARISON, PARETO, POSTS, STOP_REASONS,
  kindToState, type EventKind, type Post,
} from './demo';
import { useEvents } from './eventStore';
import { publishedOperator, useAssignments } from './assignmentStore';
import { computeMetrics, useSessionState, type SessionState } from '@/modules/auth/store/session';

/** Opening minutes of a shift — used for the availability ratio. */
const OPENING_MIN = 480;

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/* ------------------------------------------------------------------ */
/* Posts                                                               */
/* ------------------------------------------------------------------ */

/**
 * Live post list: seed posts, re-coloured by any open event, re-attributed to
 * the published assignment holder, and overridden by the operator's own
 * running session.
 */
export function useLivePosts(): Post[] {
  const events = useEvents();
  const assignments = useAssignments();
  const session = useSessionState();
  const openStop = session.stops.find((s) => !s.closedAt) ?? null;

  return POSTS.map((p) => {
    const next: Post = { ...p };

    const operator = publishedOperator(assignments, p.code);
    if (operator) next.operator = operator;

    const open = events.find(
      (e) => e.post === p.code && e.stage !== 'closed' && e.stage !== 'resolved',
    );
    if (open) next.state = kindToState[open.kind];

    if (session.session?.postCode === p.code) {
      next.operator = session.session.operator;
      next.isMine = true;
      next.state = openStop
        ? (kindToState[(openStop.eventType as EventKind) in kindToState
            ? (openStop.eventType as EventKind)
            : 'technical'])
        : 'production';
    }

    return next;
  });
}

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

export interface LiveKpi {
  trs: number;
  availability: number;
  performance: number;
  quality: number;
  cadenceKnown: boolean;
  producedOk: number;
  producedNok: number;
  stopsCount: number;
  stopMinutes: number;
  mttrMin: number;
  /** True as soon as the operator app contributed to these numbers. */
  hasLiveData: boolean;
}

export interface LivePareto {
  causeKey: string;
  minutes: number;
  kind: EventKind;
}

/** Pure computation so both hooks and exports can reuse it. */
function deriveKpi(session: SessionState, now = Date.now()): LiveKpi {
  const m = computeMetrics(session, now);
  const producedOk = KPI.producedOk + m.totalOk;
  const producedNok = KPI.producedNok + m.totalNok;
  const stopsCount = KPI.stopsCount + session.stops.length;
  const stopMinutes = KPI.stopMinutes + m.stopMin;

  const quality = clampPct((producedOk / Math.max(1, producedOk + producedNok)) * 100);
  const availability = clampPct(((OPENING_MIN - stopMinutes) / OPENING_MIN) * 100);
  const performance = KPI.performance;

  return {
    trs: clampPct((availability * performance * quality) / 10_000),
    availability,
    performance,
    quality,
    cadenceKnown: KPI.cadenceKnown,
    producedOk,
    producedNok,
    stopsCount,
    stopMinutes,
    mttrMin: Math.max(1, Math.round(stopMinutes / Math.max(1, stopsCount))),
    hasLiveData: session.declarations.length > 0 || session.stops.length > 0,
  };
}

/** Live TRS decomposition — identical on dashboard, reports, Andon and mobile. */
export function useLiveKpi(): LiveKpi {
  return deriveKpi(useSessionState());
}

const reasonKind = (causeCode: string, fallback: EventKind): EventKind =>
  STOP_REASONS.find((r) => r.code === causeCode)?.kind ?? fallback;

/** Pareto of lost minutes — seed history plus the stops declared in-session. */
export function useLivePareto(): LivePareto[] {
  const session = useSessionState();
  const now = Date.now();
  const rows = PARETO.map((p) => ({ ...p }));

  session.stops.forEach((s) => {
    const minutes = Math.max(
      1,
      Math.round(((s.closedAt ? Date.parse(s.closedAt) : now) - Date.parse(s.declaredAt)) / 60_000),
    );
    const kind = reasonKind(s.causeCode, (s.eventType as EventKind) ?? 'technical');
    const existing = rows.find((r) => r.causeKey === s.causeLabelKey);
    if (existing) existing.minutes += minutes;
    else rows.push({ causeKey: s.causeLabelKey, minutes, kind: kind in kindToState ? kind : 'technical' });
  });

  return rows.sort((a, b) => b.minutes - a.minutes);
}

/** Per-line results, with the operator's line reflecting the live session. */
export function useLiveLines() {
  const session = useSessionState();
  const kpi = deriveKpi(session);
  const m = computeMetrics(session);
  const lineKey = session.session?.lineKey;

  return LINE_COMPARISON.map((l) => {
    if (l.lineKey !== lineKey) return { ...l };
    const scrap = m.totalOk + m.totalNok
      ? Number(((m.totalNok / (m.totalOk + m.totalNok)) * 100).toFixed(1))
      : l.scrap;
    return {
      lineKey: l.lineKey,
      trs: Math.round((l.trs + kpi.trs) / 2),
      stops: l.stops + session.stops.length,
      scrap,
    };
  });
}
