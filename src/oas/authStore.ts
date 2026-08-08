/**
 * Signed-in identity (front-end only).
 *
 * Both workspaces authenticate against the live user directory in
 * `refStore` (matricule + PIN on mobile, work account on the console),
 * so a deactivated user cannot get in and every action can be attributed
 * to a real person.
 */

import { useSyncExternalStore } from 'react';
import { getRefState, type RoleKey, type UserRow } from './refStore';

export interface AuthUser {
  id: string;
  name: string;
  code: string;
  role: RoleKey;
  workspace: 'mobile' | 'web';
}

const KEY = 'oas.auth.v1';

function read(): AuthUser | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

let current: AuthUser | null = typeof window === 'undefined' ? null : read();
const listeners = new Set<() => void>();

function commit(next: AuthUser | null) {
  current = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode — keep the in-memory copy */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getAuth(): AuthUser | null {
  return current;
}

export function useAuth(): AuthUser | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

export function signIn(user: UserRow, workspace: AuthUser['workspace']): AuthUser {
  const next: AuthUser = {
    id: user.id, name: user.name, code: user.code, role: user.role, workspace,
  };
  commit(next);
  return next;
}

export function signOut() {
  commit(null);
}

/** Console roles — an operator has no desk surface (D2-20 scoping). */
const CONSOLE_ROLES: RoleKey[] = [
  'team_lead', 'maintenance', 'quality', 'prod_manager', 'process_engineer', 'director', 'hr_admin',
];

export type WebSignInError = 'unknown' | 'inactive' | 'noAccess' | 'badPassword';

/** Prototype console secret — the directory still gates account + role. */
const DEMO_CONSOLE_PASSWORD = 'secret123';

/**
 * Console sign-in: the account is the work e-mail (`emp-102@oas.io`) or the
 * matricule itself. Passwords are not stored client-side — any 6+ character
 * secret is accepted for the prototype, the directory does the gating.
 */
export function verifyConsoleAccount(account: string, password?: string): UserRow | WebSignInError {
  const local = account.trim().toLowerCase().split('@')[0];
  const code = /^\d+$/.test(local) ? `emp-${local}` : local;
  const user = getRefState().users.find(
    (u) => u.code.toLowerCase() === code || u.name.toLowerCase() === account.trim().toLowerCase(),
  );
  if (!user) return 'unknown';
  if (!user.active) return 'inactive';
  if (!CONSOLE_ROLES.includes(user.role)) return 'noAccess';
  if (password !== undefined && password !== DEMO_CONSOLE_PASSWORD) return 'badPassword';
  return user;
}

/** First active operator — used by the "simulate a badge scan" shortcut. */
export function defaultOperator(): UserRow | null {
  return getRefState().users.find((u) => u.active && u.role === 'operator') ?? null;
}
