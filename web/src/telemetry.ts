// Pure normalization of the v1 diagnostics payload into view models.
// Consumed by the Panel (Task 6) and the live tiles (Task 7). No React here.

import type { DeviceDiagnostic } from './api';

export type Battery = { percent: number | null; charging: boolean | null };

/** Clamp a battery percent into 0..100; null when the input is not a finite number. */
export function normalizeBattery(percent: unknown, charging: unknown): Battery {
  let p: number | null = null;
  if (typeof percent === 'number' && Number.isFinite(percent)) {
    p = Math.min(100, Math.max(0, percent));
  }
  let c: boolean | null = null;
  if (typeof charging === 'boolean') c = charging;
  return { percent: p, charging: c };
}

/** Map a network tag to a human label; unknown values pass through unchanged. */
export function networkLabel(network: string): string {
  switch (network) {
    case 'wifi': return 'Wi-Fi';
    case 'cellular': return 'Моб. сеть';
    case 'ethernet': return 'Ethernet';
    case 'none': return 'Нет сети';
    default: return network;
  }
}

export type DeviceView = { online: boolean; batteryLabel: string; networkLabel: string };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Narrow a `DeviceDiagnostic` into display labels. Never throws; never emits NaN/undefined%. */
export function normalizeDevice(raw: DeviceDiagnostic): DeviceView {
  const online = raw.active_session != null || raw.latest_snapshot != null;

  const snapshot = isObject(raw.latest_snapshot) ? raw.latest_snapshot : null;

  let batteryLabel = 'нет данных';
  if (snapshot !== null) {
    const { percent } = normalizeBattery(snapshot.battery_percent, snapshot.charging);
    if (percent !== null) batteryLabel = `${percent}%`;
  }

  let network = 'нет данных';
  if (snapshot !== null && typeof snapshot.network === 'string') {
    network = networkLabel(snapshot.network);
  }

  return { online, batteryLabel, networkLabel: network };
}
