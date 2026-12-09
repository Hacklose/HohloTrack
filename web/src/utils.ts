import type { DeviceDiagnostic } from './api';
import type { ActiveSession } from './types';

export function kindLabel(kind: string): string {
  if (kind === 'bookmark') return 'Закладка';
  if (kind === 'search') return 'Поиск';
  return 'История';
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let v = n;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[u]}`;
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function activeSessionOf(device: DeviceDiagnostic): ActiveSession | null {
  const s = device.active_session;
  if (!isObject(s)) return null;
  if (s.state !== 'active') return null;
  if (typeof s.id !== 'string' || typeof s.mode !== 'string') return null;
  return { id: s.id, mode: s.mode };
}

export function activeSessionsByMode(devices: DeviceDiagnostic[]): Map<string, ActiveSession> {
  const byMode = new Map<string, ActiveSession>();
  for (const d of devices) {
    const s = activeSessionOf(d);
    if (s !== null && !byMode.has(s.mode)) byMode.set(s.mode, s);
  }
  return byMode;
}
