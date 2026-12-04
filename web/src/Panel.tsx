import { useEffect, useState } from 'react';
import { diagnostics, type DeviceDiagnostic, type Diagnostics } from './api';
import { normalizeDevice } from './telemetry';

export type PanelProps = {
  baseUrl: string;
  token: string;
  onLogout: () => void;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function sessionMode(device: DeviceDiagnostic): string | null {
  const s = device.active_session;
  if (!isObject(s)) return null;
  return typeof s.mode === 'string' ? s.mode : null;
}

function sessionModes(devices: DeviceDiagnostic[]): Set<string> {
  const modes = new Set<string>();
  for (const d of devices) {
    const m = sessionMode(d);
    if (m !== null) modes.add(m);
  }
  return modes;
}

function eventText(e: unknown): string {
  if (!isObject(e)) return String(e);
  const kind = typeof e.kind === 'string' ? e.kind : '';
  const payload = e.payload;
  let p = '';
  if (typeof payload === 'string') p = payload;
  else if (payload != null) p = JSON.stringify(payload);
  return p ? `${kind}: ${p}` : kind;
}

function MediaTile({ title, active }: { title: string; active: boolean }) {
  return (
    <article className="tile">
      <h3>{title}</h3>
      {active ? <p className="live">сеанс активен</p> : <p className="placeholder">ожидает сеанс</p>}
    </article>
  );
}

export function Panel({ baseUrl, token }: PanelProps) {
  const [data, setData] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    async function poll() {
      const d = await diagnostics(baseUrl, token);
      if (!active) return;
      if (d === null) {
        setFailed(true);
      } else {
        setData(d);
        setFailed(false);
      }
    }
    void poll();
    const id = window.setInterval(() => { void poll(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [baseUrl, token]);

  const devices = data?.devices ?? [];
  const events = data?.events ?? [];
  const modes = sessionModes(devices);
  const first = devices[0];
  const firstView = first ? normalizeDevice(first) : null;

  return (
    <main className="panel">
      <header>
        <h1>Android Device Companion</h1>
        <p className="subtitle">Локальная сеть</p>
      </header>

      {failed && data === null && <p role="alert" className="panel-error">Ошибка получения данных</p>}

      <section className="devices" aria-label="Устройства">
        <h2>Устройства</h2>
        {data === null && !failed && <p className="placeholder">Загрузка…</p>}
        {devices.map((d) => {
          const v = normalizeDevice(d);
          return (
            <article key={d.id} className="device-card">
              <div className="device-head">
                <strong>{d.label}</strong>
                <span className={`status ${v.online ? 'online' : 'offline'}`}>
                  {v.online ? 'Онлайн' : 'Офлайн'}
                </span>
              </div>
              <dl>
                <dt>Сеть</dt>
                <dd>{v.networkLabel}</dd>
                <dt>Заряд</dt>
                <dd>{v.batteryLabel}</dd>
              </dl>
            </article>
          );
        })}
      </section>

      <section className="tiles" aria-label="Плитки">
        <MediaTile title="Экран" active={modes.has('screen')} />
        <MediaTile title="Камера" active={modes.has('camera')} />
        <MediaTile title="Микрофон" active={modes.has('mic')} />
        <article className="tile">
          <h3>Тестовый ввод</h3>
        </article>
        <article className="tile">
          <h3>Телеметрия</h3>
          {firstView === null ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <dl>
              <dt>Сеть</dt>
              <dd>{firstView.networkLabel}</dd>
              <dt>Заряд</dt>
              <dd>{firstView.batteryLabel}</dd>
            </dl>
          )}
        </article>
        <article className="tile">
          <h3>Журнал</h3>
          {events.length === 0 ? (
            <p className="placeholder">пусто</p>
          ) : (
            <ul>
              {events.map((e, i) => (
                <li key={i}>{eventText(e)}</li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </main>
  );
}
