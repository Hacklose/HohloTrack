// Reads the panel's *live* support sessions from GET /api/v1/support-sessions.
// Kept separate from api.ts so the diagnostics parser (a stable module) is left
// untouched; the diagnostics endpoint still only surfaces one active_session per
// device, but camera+mic are separate sessions that must be shown side by side.
import { apiUrl } from './api';
import type { ActiveSession } from './types';

export type ActiveSessionRow = { id: string; mode: string; state: string };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseRows(json: unknown): ActiveSessionRow[] {
  if (!Array.isArray(json)) return [];
  const rows: ActiveSessionRow[] = [];
  for (const item of json) {
    if (!isObject(item)) continue;
    if (typeof item.id !== 'string' || typeof item.mode !== 'string' || typeof item.state !== 'string') continue;
    rows.push({ id: item.id, mode: item.mode, state: item.state });
  }
  return rows;
}

/** GET /api/v1/support-sessions (Bearer web token) → live session rows, or [] on any failure. */
export async function fetchActiveSessions(baseUrl: string, token: string): Promise<ActiveSessionRow[]> {
  try {
    const res = await fetch(apiUrl(baseUrl, '/api/v1/support-sessions'), {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseRows(JSON.parse(text));
  } catch {
    return [];
  }
}

/** Keep only sessions the device has actually activated (a tile can render its stream). */
export function toActiveSessions(rows: ActiveSessionRow[]): ActiveSession[] {
  const out: ActiveSession[] = [];
  for (const row of rows) {
    if (row.state === 'active' && !out.some((s) => s.id === row.id)) {
      out.push({ id: row.id, mode: row.mode });
    }
  }
  return out;
}
