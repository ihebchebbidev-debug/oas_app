/**
 * Hierarchy store — BL-001 Site / Zone / Line / Post CRUD.
 *
 * Seeded from the backend-shaped fixtures (`src/oas/fixtures.ts`) and
 * persisted to localStorage, mirroring `db/migrations/003_referentials.sql`.
 * The critical-post flag itself still lives in `refStore` (BL-001 / BL-036)
 * so it keeps driving the shop-floor map; this store only owns structure
 * (create / rename / archive).
 */

import { useSyncExternalStore } from 'react';

import { sites as DB_SITES, zones as DB_ZONES, lines as DB_LINES, posts as DB_POSTS } from './fixtures';
import { logAudit } from './auditStore';

export interface SiteItem { id: string; code: string; name: string; archived: boolean }
export interface ZoneItem { id: string; siteId: string; code: string; name: string; archived: boolean }
export interface LineItem { id: string; zoneId: string; code: string; name: string; archived: boolean }
/** BL-001 — a post carries its nature and how many operators it holds (BL-023). */
export type PostType = 'production' | 'assembly' | 'control' | 'packaging';

export interface PostItem {
  id: string;
  lineId: string;
  code: string;
  name: string;
  archived: boolean;
  /** Nature of the workstation, used by the shop-floor map legend. */
  type: PostType;
  /** BL-023 — how many operators can be assigned at once (≥1). */
  capacity: number;
}

export interface HierarchyState {
  sites: SiteItem[];
  zones: ZoneItem[];
  lines: LineItem[];
  posts: PostItem[];
}

const KEY = 'oas.hierarchy.v1';

function seed(): HierarchyState {
  return {
    sites: DB_SITES.map((s) => ({ id: s.id, code: s.code, name: s.name, archived: !!s.archived_at })),
    zones: DB_ZONES.map((z) => ({ id: z.id, siteId: z.site_id, code: z.code, name: z.name, archived: !!z.archived_at })),
    lines: DB_LINES.map((l) => ({ id: l.id, zoneId: l.zone_id, code: l.code, name: l.name, archived: !!l.archived_at })),
    posts: DB_POSTS.map((p) => ({
      id: p.id,
      lineId: p.line_id,
      code: p.code,
      name: p.name,
      archived: !!p.archived_at,
      type: 'production' as PostType,
      capacity: 1,
    })),
  };
}

function read(): HierarchyState {
  // Older snapshots predate `type` / `capacity`, so posts are normalised on read.
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed();
    return { ...seed(), ...(JSON.parse(raw) as Partial<HierarchyState>) };
  } catch {
    return seed();
  }
}

let state: HierarchyState = typeof window === 'undefined' ? seed() : read();
const listeners = new Set<() => void>();

function commit(next: HierarchyState) {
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

export function useHierarchyState(): HierarchyState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

const uid = (p: string) => `${p}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;

function nextCode(prefix: string, existing: string[]) {
  let n = 1;
  while (existing.includes(`${prefix}-${String(n).padStart(2, '0')}`)) n += 1;
  return `${prefix}-${String(n).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Sites                                                               */
/* ------------------------------------------------------------------ */

export function addSite(name: string) {
  if (!name.trim()) return;
  const code = nextCode('SITE', state.sites.map((s) => s.code));
  commit({ ...state, sites: [...state.sites, { id: uid('site'), code, name: name.trim(), archived: false }] });
  logAudit('hierarchy.create', `site ${code}`, name.trim());
}

export function renameSite(id: string, name: string) {
  if (!name.trim()) return;
  commit({ ...state, sites: state.sites.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)) });
  logAudit('hierarchy.rename', `site ${id}`, name.trim());
}

export function archiveSite(id: string) {
  commit({ ...state, sites: state.sites.map((s) => (s.id === id ? { ...s, archived: !s.archived } : s)) });
  const s = state.sites.find((x) => x.id === id);
  logAudit('hierarchy.archive', `site ${s?.code ?? id}`, s?.archived ? 'archived' : 'restored');
}

/* ------------------------------------------------------------------ */
/* Zones                                                               */
/* ------------------------------------------------------------------ */

export function addZone(siteId: string, name: string) {
  if (!name.trim()) return;
  const code = nextCode('ZN', state.zones.map((z) => z.code));
  commit({ ...state, zones: [...state.zones, { id: uid('zone'), siteId, code, name: name.trim(), archived: false }] });
  logAudit('hierarchy.create', `zone ${code}`, name.trim());
}

export function renameZone(id: string, name: string) {
  if (!name.trim()) return;
  commit({ ...state, zones: state.zones.map((z) => (z.id === id ? { ...z, name: name.trim() } : z)) });
  logAudit('hierarchy.rename', `zone ${id}`, name.trim());
}

export function archiveZone(id: string) {
  commit({ ...state, zones: state.zones.map((z) => (z.id === id ? { ...z, archived: !z.archived } : z)) });
  const z = state.zones.find((x) => x.id === id);
  logAudit('hierarchy.archive', `zone ${z?.code ?? id}`, z?.archived ? 'archived' : 'restored');
}

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

export function addLine(zoneId: string, name: string) {
  if (!name.trim()) return;
  const code = nextCode('LN', state.lines.map((l) => l.code));
  commit({ ...state, lines: [...state.lines, { id: uid('line'), zoneId, code, name: name.trim(), archived: false }] });
  logAudit('hierarchy.create', `line ${code}`, name.trim());
}

export function renameLine(id: string, name: string) {
  if (!name.trim()) return;
  commit({ ...state, lines: state.lines.map((l) => (l.id === id ? { ...l, name: name.trim() } : l)) });
  logAudit('hierarchy.rename', `line ${id}`, name.trim());
}

export function archiveLine(id: string) {
  commit({ ...state, lines: state.lines.map((l) => (l.id === id ? { ...l, archived: !l.archived } : l)) });
  const l = state.lines.find((x) => x.id === id);
  logAudit('hierarchy.archive', `line ${l?.code ?? id}`, l?.archived ? 'archived' : 'restored');
}

/* ------------------------------------------------------------------ */
/* Posts                                                               */
/* ------------------------------------------------------------------ */

export function addPost(lineId: string, name: string) {
  if (!name.trim()) return;
  const code = nextCode('PO', state.posts.map((p) => p.code));
  commit({
    ...state,
    posts: [
      ...state.posts,
      { id: uid('post'), lineId, code, name: name.trim(), archived: false, type: 'production', capacity: 1 },
    ],
  });
  logAudit('hierarchy.create', `post ${code}`, name.trim());
}

/** BL-001 / BL-023 — edit the nature and the operator capacity of a post. */
export function setPostAttributes(id: string, patch: { type?: PostType; capacity?: number }) {
  const post = state.posts.find((p) => p.id === id);
  if (!post) return;
  const capacity = patch.capacity === undefined ? post.capacity : Math.max(1, Math.round(patch.capacity) || 1);
  const type = patch.type ?? post.type;
  commit({ ...state, posts: state.posts.map((p) => (p.id === id ? { ...p, type, capacity } : p)) });
  logAudit('hierarchy.update', `post ${post.code}`, `${type} · capacity ${capacity}`);
}

/** Capacity lookup by post code — used by assignments and KPI weighting. */
export function postCapacity(code: string): number {
  return state.posts.find((p) => p.code === code)?.capacity ?? 1;
}

export function renamePost(id: string, name: string) {
  if (!name.trim()) return;
  commit({ ...state, posts: state.posts.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)) });
  logAudit('hierarchy.rename', `post ${id}`, name.trim());
}

export function archivePost(id: string) {
  commit({ ...state, posts: state.posts.map((p) => (p.id === id ? { ...p, archived: !p.archived } : p)) });
  const p = state.posts.find((x) => x.id === id);
  logAudit('hierarchy.archive', `post ${p?.code ?? id}`, p?.archived ? 'archived' : 'restored');
}
