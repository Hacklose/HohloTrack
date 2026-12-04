import { useEffect, useRef, useState, type ReactNode } from 'react';
import { diagnostics, endSession, signalUrl, type DeviceDiagnostic, type Diagnostics } from './api';
import { journalEntries, normalizeDevice, pushCapped } from './telemetry';
import { Receiver } from './webrtc';

export type PanelProps = {
  baseUrl: string;
  token: string;
  onLogout: () => void;
};

type TextEntry = { id: number; text: string };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function sessionMode(device: DeviceDiagnostic): string | null {
  const s = device.active_session;
  if (!isObject(s)) return null;
  if (s.state !== 'active') return null;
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

type ActiveSession = { id: string; mode: string };

function activeSessionOf(device: DeviceDiagnostic): ActiveSession | null {
  const s = device.active_session;
  if (!isObject(s)) return null;
  if (s.state !== 'active') return null;
  if (typeof s.id !== 'string' || typeof s.mode !== 'string') return null;
  return { id: s.id, mode: s.mode };
}

function findActiveSession(devices: DeviceDiagnostic[]): ActiveSession | null {
  for (const d of devices) {
    const s = activeSessionOf(d);
    if (s !== null) return s;
  }
  return null;
}

function MediaTile({ title, active, children }: { title: string; active: boolean; children?: ReactNode }) {
  const hasMedia = children != null && children !== false;
  return (
    <article className="tile">
      <h3>{title}</h3>
      {hasMedia ? (
        children
      ) : active ? (
        <p className="live">сеанс активен</p>
      ) : (
        <p className="placeholder">ожидает сеанс</p>
      )}
    </article>
  );
}

function LiveVideo({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted style={{ width: '100%', maxHeight: 220, background: '#000' }} />;
}

function LiveAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay style={{ width: '100%' }} />;
}

export function Panel({ baseUrl, token, onLogout }: PanelProps) {
  const [data, setData] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [textLog, setTextLog] = useState<TextEntry[]>([]);
  const [textEvents, setTextEvents] = useState<TextEntry[]>([]);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const receiverRef = useRef<Receiver | null>(null);
  const textSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    let inflight = false;
    let timer: number | null = null;

    async function poll() {
      if (inflight) return;
      inflight = true;
      try {
        const r = await diagnostics(baseUrl, token);
        if (!active) return;
        if (r.status === 'unauthorized') {
          onLogout();
          return;
        }
        if (r.status === 'error') {
          setFailed(true);
        } else {
          setData(r.data);
          setFailed(false);
        }
      } finally {
        inflight = false;
      }
      if (active) {
        timer = window.setTimeout(() => { void poll(); }, 5000);
      }
    }
    void poll();
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [baseUrl, token]);

  const devices = data?.devices ?? [];
  const events = data?.events ?? [];
  const modes = sessionModes(devices);
  const first = devices[0];
  const firstView = first ? normalizeDevice(first) : null;
  const activeSession = findActiveSession(devices);
  const activeSessionId = activeSession?.id ?? null;
  const activeMode = activeSession?.mode ?? null;

  useEffect(() => {
    if (activeSessionId === null) {
      setStream(null);
      return;
    }
    const receiver = new Receiver();
    receiverRef.current = receiver;
    setClosedReason(null);
    receiver.start(
      signalUrl(baseUrl, activeSessionId, token),
      (s) => setStream(s),
      (t) => {
        const entry: TextEntry = { id: textSeqRef.current++, text: t };
        setTextLog((prev) => pushCapped(prev, entry, 200));
        setTextEvents((prev) => pushCapped(prev, entry, 200));
      },
      (reason) => {
        setClosedReason(reason);
        setStream(null);
        setTextLog([]);
        setTextEvents([]);
      },
    );
    return () => {
      receiver.stop('user_stopped');
      if (receiverRef.current === receiver) receiverRef.current = null;
    };
  }, [activeSessionId, baseUrl, token]);

  async function handleEnd() {
    if (activeSessionId === null) return;
    await endSession(baseUrl, token, activeSessionId, 'user_stopped');
    receiverRef.current?.stop('user_stopped');
  }

  return (
    <main className="panel">
      <header>
        <h1>Android Device Companion</h1>
        <p className="subtitle">Локальная сеть</p>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {activeSessionId !== null && (
            <button type="button" onClick={() => void handleEnd()}>Завершить сеанс</button>
          )}
          <button type="button" onClick={onLogout}>Выйти</button>
        </div>
      </header>

      {failed && (
        <p role="alert" className="panel-error">
          {data === null ? 'Ошибка получения данных' : 'Связь потеряна'}
        </p>
      )}
      {closedReason !== null && <p role="status" className="placeholder">{closedReason}</p>}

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
        <MediaTile title="Экран" active={modes.has('screen')}>
          {activeMode === 'screen' && <LiveVideo stream={stream} />}
        </MediaTile>
        <MediaTile title="Камера" active={modes.has('camera')}>
          {activeMode === 'camera' && <LiveVideo stream={stream} />}
        </MediaTile>
        <MediaTile title="Микрофон" active={modes.has('mic')}>
          {activeMode === 'mic' && <LiveAudio stream={stream} />}
        </MediaTile>
        <article className="tile">
          <h3>Тестовый ввод</h3>
          {textLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {textLog.map((e) => (
                <li key={e.id}>{e.text}</li>
              ))}
            </ul>
          )}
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
              {journalEntries(events).map((line, i) => (
                <li key={`ev-${i}`}>{line}</li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </main>
  );
}
