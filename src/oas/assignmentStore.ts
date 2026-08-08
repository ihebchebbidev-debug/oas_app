/**
 * Assignment store — shared between the supervision console (M3 Affectations)
 * and the operator mobile app.
 *
 * Front-end only for now: persisted in localStorage so a published board
 * survives reloads and is visible to the operator view. Row shapes mirror
 * `db/migrations/004_shifts_assignments_causes.sql`.
 */

import { useSyncExternalStore } from 'react';

import { POSTS } from './demo';
import { profiles as DB_PROFILES } from './fixtures';
import { logAudit } from './auditStore';

/** BL-019 / BL-020 — three live presence lists instead of a binary switch. */
export type Presence = 'confirmed' | 'pending' | 'absent';

export const PRESENCES: Presence[] = ['confirmed', 'pending', 'absent'];

export interface AssignmentState {
  /** postCode -> operator full name (null = post left open) */
  assignments: Record<string, string | null>;
  /** operator full name -> presence state for the current shift */
  presence: Record<string, Presence>;
  /** ISO date of the last publication, null while the board is a draft */
  publishedAt: string | null;
}

export const ROSTER: string[] = DB_PROFILES.map((p) => p.full_name);
export const BOARD_POSTS = POSTS.slice(0, 8).map((p) => ({ code: p.code, lineKey: p.lineKey }));

const KEY = 'oas.assignments.v2';

function seed(): AssignmentState {
  const assignments: Record<string, string | null> = {};
  // One operator holds at most one post: hand out the roster in order, then
  // leave the remaining posts open for the team leader to fill.
  const pool = [...ROSTER];
  BOARD_POSTS.forEach((p, i) => {
    assignments[p.code] = i % 3 === 2 ? null : (pool.shift() ?? null);
  });
  // Start of shift: a few operators already badged in, the rest are awaited.
  const presence: Record<string, Presence> = {};
  ROSTER.forEach((name, i) => { presence[name] = i % 4 === 3 ? 'pending' : 'confirmed'; });
  return { assignments, presence, publishedAt: null };
}

function read(): AssignmentState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed();
    const parsed = JSON.parse(raw) as Partial<AssignmentState>;
    return { ...seed(), ...parsed };
  } catch {
    return seed();
  }
}

let state: AssignmentState = typeof window === 'undefined' ? seed() : read();
const listeners = new Set<() => void>();

function commit(next: AssignmentState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode — keep memory state */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAssignments(): AssignmentState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** Assign (or clear with null) one post — an operator holds a single post. */
export function assignPost(postCode: string, operator: string | null) {
  const assignments = { ...state.assignments };
  if (operator) {
    Object.keys(assignments).forEach((code) => {
      if (assignments[code] === operator) assignments[code] = null;
    });
  }
  assignments[postCode] = operator;
  commit({ ...state, assignments, publishedAt: null });
}

export function releasePost(postCode: string) {
  assignPost(postCode, null);
}

/** Fill every open post with the next confirmed operator (BL-020). */
export function autoFill() {
  const assignments = { ...state.assignments };
  const taken = new Set(Object.values(assignments).filter(Boolean) as string[]);
  const pool = ROSTER.filter((n) => state.presence[n] === 'confirmed' && !taken.has(n));
  Object.keys(assignments).forEach((code) => {
    if (!assignments[code] && pool.length) assignments[code] = pool.shift()!;
  });
  commit({ ...state, assignments, publishedAt: null });
}

export function clearAll() {
  const assignments: Record<string, string | null> = {};
  Object.keys(state.assignments).forEach((code) => { assignments[code] = null; });
  commit({ ...state, assignments, publishedAt: null });
}

export function publishAssignments() {
  commit({ ...state, publishedAt: new Date().toISOString() });
  const filled = Object.values(state.assignments).filter(Boolean).length;
  logAudit('assignment.publish', 'assignments', `${filled}/${Object.keys(state.assignments).length} posts filled`);
}

/**
 * BL-020 — move an operator between the three presence lists.
 * Declaring an absence frees the post immediately and un-publishes the board,
 * so the team leader has to re-arbitrate before operators see it.
 */
export function setPresence(operator: string, presenceState: Presence) {
  const presence = { ...state.presence, [operator]: presenceState };
  const assignments = { ...state.assignments };
  if (presenceState === 'absent') {
    Object.keys(assignments).forEach((code) => {
      if (assignments[code] === operator) assignments[code] = null;
    });
  }
  commit({
    ...state,
    presence,
    assignments,
    publishedAt: presenceState === 'absent' ? null : state.publishedAt,
  });
  logAudit('presence.confirm', `operator ${operator}`, presenceState);
}

/** BL-019 — the operator confirms their own presence from the tablet. */
export function confirmPresence(operator: string) {
  if (!operator || state.presence[operator] === 'confirmed') return;
  setPresence(operator, 'confirmed');
}

/* ------------------------------------------------------------------ */
/* Selectors                                                           */
/* ------------------------------------------------------------------ */

/** Operator the team leader assigned to a post — only once published. */
export function publishedOperator(s: AssignmentState, postCode: string): string | null {
  if (!s.publishedAt) return null;
  return s.assignments[postCode.toUpperCase()] ?? null;
}

export function presenceOf(s: AssignmentState, operator: string): Presence {
  return s.presence[operator] ?? 'pending';
}

export function assignmentCounts(s: AssignmentState) {
  const codes = Object.keys(s.assignments);
  const assigned = codes.filter((c) => s.assignments[c]).length;
  const count = (p: Presence) => ROSTER.filter((n) => presenceOf(s, n) === p).length;
  return {
    assigned,
    total: codes.length,
    confirmed: count('confirmed'),
    pending: count('pending'),
    absent: count('absent'),
    /** kept for the header badge: operators unavailable for assignment */
    inactive: count('absent'),
  };
}
