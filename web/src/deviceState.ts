import type { DeviceDiagnostic } from './api';

/**
 * UI states derivable from the data the panel actually receives.
 *
 * `active_session.state` on a device diagnostic is only ever `connecting`
 * or `active` (or the field is absent) — the backend filters it to
 * `ACTIVE_STATES = {connecting, active}`. The remaining states here are
 * derived from other signals: `offline` from `online === false`, `empty`
 * from a section's log being empty, `default` when there is no session.
 */
export type UiState = 'default' | 'loading' | 'empty' | 'offline' | 'active';

/** Read the device's current `active_session.state` string ('' when absent). */
export function readSessionState(selected: DeviceDiagnostic): string {
  const s = selected.active_session;
  if (typeof s === 'object' && s !== null) {
    const state = (s as Record<string, unknown>).state;
    if (typeof state === 'string') return state;
  }
  return '';
}

/** Map a backend `active_session.state` onto the UI state vocabulary. */
export function toUiState(state: string): UiState {
  switch (state) {
    case 'active': return 'active';
    case 'connecting': return 'loading';
    default: return 'default';
  }
}

export function stateLabel(state: UiState): string {
  switch (state) {
    case 'offline': return 'не в сети';
    case 'active': return 'активно';
    case 'empty': return 'пусто';
    case 'loading': return 'подключение…';
    default: return 'готово';
  }
}

/** Data-section state: offline wins, else active vs empty by data presence. */
export function dataState(online: boolean, hasData: boolean): UiState {
  if (!online) return 'offline';
  return hasData ? 'active' : 'empty';
}

export function bannerFor(state: UiState): { cls: string; text: string } | null {
  switch (state) {
    case 'offline': return { cls: 'mut', text: 'Устройство не в сети. Действия будут недоступны до восстановления связи.' };
    case 'loading': return { cls: 'mut', text: 'Установка соединения с устройством…' };
    case 'active': return { cls: 'suc', text: 'Сеанс активен — данные передаются в реальном времени.' };
    default: return null;
  }
}
