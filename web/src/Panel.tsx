import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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

type ActiveSession = { id: string; mode: string };

function activeSessionOf(device: DeviceDiagnostic): ActiveSession | null {
  const s = device.active_session;
  if (!isObject(s)) return null;
  if (s.state !== 'active') return null;
  if (typeof s.id !== 'string' || typeof s.mode !== 'string') return null;
  return { id: s.id, mode: s.mode };
}

/** mode → active session, first device wins per mode, so every active mode gets a live receiver. */
function activeSessionsByMode(devices: DeviceDiagnostic[]): Map<string, ActiveSession> {
  const byMode = new Map<string, ActiveSession>();
  for (const d of devices) {
    const s = activeSessionOf(d);
    if (s !== null && !byMode.has(s.mode)) byMode.set(s.mode, s);
  }
  return byMode;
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

type ModeStatus = 'connecting' | 'failed' | null;

/** Owns one Receiver for a single mode, rendering live media from its own stream. */
function ModeReceiver({
  mode,
  sessionId,
  baseUrl,
  token,
  register,
  unregister,
  onText,
  onClosed,
  render,
}: {
  mode: string;
  sessionId: string;
  baseUrl: string;
  token: string;
  register: (mode: string, receiver: Receiver) => void;
  unregister: (mode: string, receiver: Receiver) => void;
  onText: (text: string) => void;
  onClosed: (reason: string) => void;
  render: (stream: MediaStream) => ReactNode;
}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<ModeStatus>('connecting');

  useEffect(() => {
    const receiver = new Receiver();
    register(mode, receiver);
    setStatus('connecting');
    receiver.start(
      signalUrl(baseUrl, sessionId),
      token,
      (s) => {
        setStream(s);
        setStatus(null);
      },
      onText,
      (reason) => {
        if (reason === 'teardown') return;
        onClosed(reason);
        setStatus('failed');
        setStream(null);
      },
    );
    return () => {
      receiver.stop('teardown');
      unregister(mode, receiver);
    };
  }, [mode, sessionId, baseUrl, token, register, unregister, onText, onClosed]);

  return (
    <>
      {status === 'connecting' && <p className="live">подключение…</p>}
      {status === 'failed' && <p className="placeholder">ошибка соединения</p>}
      {stream !== null && render(stream)}
    </>
  );
}

export function Panel({ baseUrl, token, onLogout }: PanelProps) {
  const [data, setData] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);
  const [textLog, setTextLog] = useState<TextEntry[]>([]);
  const [textEvents, setTextEvents] = useState<TextEntry[]>([]);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const receiversRef = useRef(new Map<string, Receiver>());
  const textSeqRef = useRef(0);
  const prevHasActiveSessionRef = useRef(false);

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
          const nextHasActive = activeSessionsByMode(r.data.devices).size > 0;
          if (prevHasActiveSessionRef.current && !nextHasActive) {
            setTextLog([]);
            setTextEvents([]);
            setClosedReason(null);
          }
          prevHasActiveSessionRef.current = nextHasActive;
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
  const first = devices[0];
  const firstView = first ? normalizeDevice(first) : null;
  const activeSessions = activeSessionsByMode(devices);
  const screenSession = activeSessions.get('screen');
  const cameraSession = activeSessions.get('camera');
  const micSession = activeSessions.get('mic');
  const sessionsById = new Map<string, ActiveSession>();
  for (const s of activeSessions.values()) sessionsById.set(s.id, s);
  const hasActiveSession = sessionsById.size > 0;

  const register = useCallback((mode: string, receiver: Receiver) => {
    receiversRef.current.set(mode, receiver);
    setClosedReason(null);
  }, []);

  const unregister = useCallback((mode: string, receiver: Receiver) => {
    const map = receiversRef.current;
    if (map.get(mode) === receiver) map.delete(mode);
  }, []);

  const onText = useCallback((text: string) => {
    const entry: TextEntry = { id: textSeqRef.current++, text };
    setTextLog((prev) => pushCapped(prev, entry, 200));
    setTextEvents((prev) => pushCapped(prev, entry, 200));
  }, []);

  const onClosed = useCallback((reason: string) => {
    setClosedReason(reason);
  }, []);

  async function handleEnd() {
    for (const id of sessionsById.keys()) {
      await endSession(baseUrl, token, id, 'user_stopped');
    }
    const map = receiversRef.current;
    for (const receiver of map.values()) receiver.stop('user_stopped');
    map.clear();
    setTextLog([]);
    setTextEvents([]);
    setClosedReason(null);
  }

  return (
    <main className="panel">
      <header>
        <h1>Android Device Companion</h1>
        <p className="subtitle">Локальная сеть</p>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {hasActiveSession && (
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
        <MediaTile title="Экран" active={screenSession != null}>
          {screenSession != null && (
            <ModeReceiver
              key="screen"
              mode="screen"
              sessionId={screenSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => <LiveVideo stream={stream} />}
            />
          )}
        </MediaTile>
        <MediaTile title="Камера" active={cameraSession != null}>
          {cameraSession != null && (
            <ModeReceiver
              key="camera"
              mode="camera"
              sessionId={cameraSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => <LiveVideo stream={stream} />}
            />
          )}
        </MediaTile>
        <MediaTile title="Микрофон" active={micSession != null}>
          {micSession != null && (
            <ModeReceiver
              key="mic"
              mode="mic"
              sessionId={micSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => <LiveAudio stream={stream} />}
            />
          )}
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
