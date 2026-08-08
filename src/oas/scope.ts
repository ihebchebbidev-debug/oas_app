/**
 * BL-012 — account perimeter (site / lines).
 *
 * A console account can be limited to a subset of production lines. Every
 * console view runs its data through `inScope()`, so a line supervisor only
 * sees his own lines while a director keeps the whole site.
 */

import { LINE_KEYS } from './demo';
import { useAuth } from './authStore';
import { useRefState } from './refStore';

export interface Scope {
  /** Allowed line keys — always a concrete list. */
  lines: string[];
  /** True when the account covers the whole site. */
  wholeSite: boolean;
  inScope: (lineKey: string) => boolean;
}

export function useScope(): Scope {
  const auth = useAuth();
  const { users } = useRefState();
  const row = auth ? users.find((u) => u.id === auth.id) : null;
  const lines = row?.scopeLines?.length ? row.scopeLines : [...LINE_KEYS];
  const wholeSite = lines.length === LINE_KEYS.length;
  return {
    lines,
    wholeSite,
    inScope: (lineKey: string) => lines.includes(lineKey),
  };
}
