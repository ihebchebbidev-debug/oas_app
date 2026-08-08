/**
 * BL-046 — live audit journal.
 *
 * Every mutating action in the prototype appends an entry here (append-only,
 * persisted in localStorage). The console's "Journal d'audit" tab reads this
 * store, so what it shows is what actually happened in the app — not fixtures.
 *
 * Row shape mirrors `db/migrations/00x_audit_log.sql`: actor, action, entity,
 * detail, timestamp. Swapping to the server is an insert + select change.
 */

import { useSyncExternalStore } from 'react';

export type AuditAction =
  | 'session.open' | 'session.close' | 'session.switch' | 'presence.confirm'
  | 'declaration.create' | 'declaration.correct'
  | 'stop.open' | 'stop.close'
  | 'event.take' | 'event.advance' | 'event.onsite' | 'event.close' | 'event.ack' | 'event.requalify'
  | 'event.escalate' | 'event.busy'
  | 'cadence.update' | 'cadence.create'
  | 'cause.propose' | 'cause.review' | 'cause.create' | 'cause.update' | 'cause.delete'
  | 'product.create' | 'product.update' | 'product.delete'
  | 'user.create' | 'user.toggle' | 'user.role' | 'user.pin'
  | 'equipment.create' | 'equipment.update' | 'equipment.delete'
  | 'post.critical'
  | 'hierarchy.create' | 'hierarchy.rename' | 'hierarchy.archive' | 'hierarchy.update'
  | 'import.apply' | 'assignment.publish' | 'shift.signoff' | 'queue.sync'
  | 'shift.create' | 'shift.update' | 'shift.delete';

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: AuditAction;
  entity: string;
  detail: string;
}

const KEY = 'oas.audit.v1';
// A generous cap so the 2-year IATF retention window is never truncated
// by day-to-day usage; only a hard runaway is guarded against.
const MAX = 20000;

function read(): AuditEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AuditEntry[]) : [];
  } catch {
    return [];
  }
}

let entries: AuditEntry[] = typeof window === 'undefined' ? [] : read();
const listeners = new Set<() => void>();

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Append-only: entries are never edited nor deleted, only rotated at MAX. */
export function logAudit(action: AuditAction, entity: string, detail = '', actor?: string) {
  const who =
    actor ??
    (() => {
      try {
        const raw = localStorage.getItem('oas.auth.v1');
        return raw ? (JSON.parse(raw) as { name?: string }).name ?? 'system' : 'system';
      } catch {
        return 'system';
      }
    })();
  entries = [
    { id: `au-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, at: new Date().toISOString(), actor: who, action, entity, detail },
    ...entries,
  ].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* private mode — keep the in-memory copy */
  }
  listeners.forEach((l) => l());
}

export function useAuditLog(): AuditEntry[] {
  return useSyncExternalStore(subscribe, () => entries, () => entries);
}
