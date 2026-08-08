/**
 * Plugin activation store.
 *
 * OAS runs offline-first on the shop floor, so activations live in
 * localStorage behind a tiny observable store. The shape matches the
 * mother_app `PluginActivation[]` contract, so swapping this file for a REST
 * client later is a drop-in change — nothing else in the app reads storage.
 */
import {
  ALL_PLUGIN_CODES,
  getPluginByCode,
  getTransitiveDependencies,
  getTransitiveDependents,
} from './registry';
import type { PluginActivation } from './types';

const STORAGE_KEY = 'oas.plugins.activations.v1';

type Snapshot = Record<string, boolean>;

function read(): Snapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Snapshot;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let snapshot: Snapshot = read();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function persist(next: Snapshot) {
  snapshot = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota — in-memory state still applies for this session */
  }
  emit();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSnapshot(): Snapshot {
  return snapshot;
}

/** Unknown codes default to enabled; core plugins can never be off. */
export function isEnabled(code: string): boolean {
  if (getPluginByCode(code)?.isCore) return true;
  return snapshot[code] !== false;
}

export function listActivations(): PluginActivation[] {
  return ALL_PLUGIN_CODES().map((code) => ({ code, isEnabled: isEnabled(code) }));
}

/**
 * Toggle a plugin, cascading the dependency graph:
 *  - enabling pulls in every transitive dependency,
 *  - disabling pushes out every transitive dependent.
 * Core plugins are ignored.
 */
export function setEnabled(code: string, enabled: boolean): void {
  const manifest = getPluginByCode(code);
  if (!manifest || manifest.isCore) return;

  const next: Snapshot = { ...snapshot };
  const affected = enabled
    ? [code, ...getTransitiveDependencies(code)]
    : [code, ...getTransitiveDependents(code)];

  for (const c of affected) {
    if (getPluginByCode(c)?.isCore) continue;
    next[c] = enabled;
  }
  persist(next);
}

export function resetActivations(): void {
  persist({});
}
