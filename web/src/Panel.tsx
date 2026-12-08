import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { channelUrl, createSession, diagnostics, downloadFile, endSession, signalUrl, type DeviceDiagnostic, type Diagnostics } from './api';
import { Channel } from './channel';
import { assembleScreenshot, autoFrameJson, clickJson, fileGetJson, globalJson, mapVideoTap, screenshotJson, scrollDir, scrollJson, sessionJoinJson, typeJson } from './control';
import { journalEntries, normalizeDevice, pushCapped } from './telemetry';
import {
  parseCallLog,
  parseClipboard,
  parseContacts,
  parseFiles,
  parseHistory,
  parseLocation,
  parseRecord,
  parseRecordDone,
  parseSms,
  type CallRow,
  type ContactRow,
  type FileRow,
  type HistoryRow,
} from './frames';
import { recordWavDataUrl } from './record';
import { Receiver } from './webrtc';

export type PanelProps = {
  baseUrl: string;
  token: string;
  onLogout: () => void;
};

type TextEntry = { id: number; text: string };
type NotifyEntry = { id: number; app: string; title: string; body: string; time: string };
type ClipEntry = { id: number; label: string; text: string };
type LocEntry = { id: number; lat: number; lon: number; age: number };
type SmsEntry = { id: number; address: string; body: string; time: string };
type Recording = { chunks: string[]; seconds: number };

type PendingFile = { action: 'view' | 'download'; name: string };

/** Russian badge for a browser row's kind ("history" | "bookmark" | "search"). */
function kindLabel(kind: string): string {
  if (kind === 'bookmark') return 'Закладка';
  if (kind === 'search') return 'Поиск';
  return 'История';
}

function formatBytes(n: number): string {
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

/** Transparent canvas over the live video: taps → click, wheel → scroll frames. */
function ControlOverlay({
  screenW,
  screenH,
  onPoint,
  onScroll,
}: {
  screenW: number;
  screenH: number;
  onPoint: (x: number, y: number) => void;
  onScroll: (dir: string, x: number, y: number) => void;
}) {
  const handleTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = mapVideoTap(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, screenW, screenH);
    onPoint(p.x, p.y);
  };
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = mapVideoTap(rect.width / 2, rect.height / 2, rect.width, rect.height, screenW, screenH);
    onScroll(scrollDir(e.deltaY), p.x, p.y);
  };
  return (
    <canvas
      onPointerDown={handleTap}
      onWheel={handleWheel}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
    />
  );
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
  const [notifyLog, setNotifyLog] = useState<NotifyEntry[]>([]);
  const [shot, setShot] = useState<string | null>(null);
  const [liveFrame, setLiveFrame] = useState<string | null>(null);
  const [autoCapturing, setAutoCapturing] = useState(false);
  const [channelClosed, setChannelClosed] = useState<string | null>(null);
  const [typeValue, setTypeValue] = useState('');
  const [clipLog, setClipLog] = useState<ClipEntry[]>([]);
  const [locLog, setLocLog] = useState<LocEntry[]>([]);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imagePreviewName, setImagePreviewName] = useState('');
  const [smsLog, setSmsLog] = useState<SmsEntry[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [recordings, setRecordings] = useState<Map<string, Recording>>(new Map());
  const receiversRef = useRef(new Map<string, Receiver>());
  const channelRef = useRef<Channel | null>(null);
  const chunksRef = useRef<string[]>([]);
  const totalRef = useRef<number | null>(null);
  const liveChunksRef = useRef<string[]>([]);
  const liveTotalRef = useRef<number | null>(null);
  const pendingFilesRef = useRef(new Map<string, PendingFile>());
  const textSeqRef = useRef(0);
  const notifySeqRef = useRef(0);
  const clipSeqRef = useRef(0);
  const locSeqRef = useRef(0);
  const smsSeqRef = useRef(0);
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

  /** One handler for every frame the device relays over the pairing channel. */
  const onChannelFrame = useCallback((text: string) => {
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObject(msg)) return;
    switch (msg.type) {
      case 'text': {
        if (typeof msg.data === 'string' && msg.data.length > 0) {
          const entry: TextEntry = { id: textSeqRef.current++, text: msg.data };
          setTextLog((prev) => pushCapped(prev, entry, 200));
          setTextEvents((prev) => pushCapped(prev, entry, 200));
        }
        return;
      }
      case 'notify': {
        const title = typeof msg.title === 'string' ? msg.title : '';
        const entry: NotifyEntry = {
          id: notifySeqRef.current++,
          app: typeof msg.app === 'string' ? msg.app : '',
          title,
          body: typeof msg.body === 'string' ? msg.body : title,
          time: typeof msg.time === 'number' ? new Date(msg.time).toLocaleTimeString() : '',
        };
        setNotifyLog((prev) => pushCapped(prev, entry, 50));
        return;
      }
      case 'screenshot': {
        if (typeof msg.data !== 'string') return;
        if (msg.live === true) {
          // Autonomous stream frame → the live tile (not the on-demand dialog).
          if (typeof msg.total === 'number' && liveTotalRef.current !== msg.total) {
            liveChunksRef.current = [];
            liveTotalRef.current = msg.total;
          }
          liveChunksRef.current.push(text);
          if (liveTotalRef.current !== null && liveChunksRef.current.length >= liveTotalRef.current) {
            const joined = assembleScreenshot(...liveChunksRef.current);
            liveChunksRef.current = [];
            liveTotalRef.current = null;
            if (joined.length > 0) setLiveFrame('data:image/jpeg;base64,' + joined);
          }
          return;
        }
        if (typeof msg.total === 'number' && totalRef.current !== msg.total) {
          chunksRef.current = [];
          totalRef.current = msg.total;
        }
        chunksRef.current.push(text);
        if (totalRef.current !== null && chunksRef.current.length >= totalRef.current) {
          const joined = assembleScreenshot(...chunksRef.current);
          chunksRef.current = [];
          totalRef.current = null;
          if (joined.length > 0) setShot('data:image/jpeg;base64,' + joined);
        }
        return;
      }
      case 'clipboard': {
        const clip = parseClipboard(text);
        if (clip !== null) {
          const entry: ClipEntry = { id: clipSeqRef.current++, label: clip.label, text: clip.text };
          setClipLog((prev) => pushCapped(prev, entry, 20));
        }
        return;
      }
      case 'location': {
        const fix = parseLocation(text);
        if (fix !== null) {
          const entry: LocEntry = { id: locSeqRef.current++, lat: fix.lat, lon: fix.lon, age: fix.age };
          setLocLog((prev) => pushCapped(prev, entry, 20));
        }
        return;
      }
      case 'files': {
        setFiles(parseFiles(text));
        return;
      }
      case 'sms': {
        const sms = parseSms(text);
        if (sms !== null) {
          const entry: SmsEntry = {
            id: smsSeqRef.current++,
            address: sms.address,
            body: sms.body,
            time: sms.ts > 0 ? new Date(sms.ts).toLocaleString() : '',
          };
          setSmsLog((prev) => pushCapped(prev, entry, 20));
        }
        return;
      }
      case 'contacts': {
        setContacts(parseContacts(text));
        return;
      }
      case 'calllog': {
        setCalls(parseCallLog(text));
        return;
      }
      case 'record': {
        const rec = parseRecord(text);
        if (rec !== null) {
          setRecordings((prev) => {
            const next = new Map(prev);
            const cur = next.get(rec.number);
            const chunks = rec.seq === 0 ? [] : cur?.chunks ?? [];
            next.set(rec.number, { chunks: [...chunks, rec.data], seconds: cur?.seconds ?? 0 });
            return next;
          });
        }
        return;
      }
      case 'recordDone': {
        const done = parseRecordDone(text);
        if (done !== null) {
          setRecordings((prev) => {
            const next = new Map(prev);
            const cur = next.get(done.number);
            next.set(done.number, { chunks: cur?.chunks ?? [], seconds: done.seconds });
            return next;
          });
        }
        return;
      }
      case 'history': {
        setHistory(parseHistory(text));
        return;
      }
      case 'fileReady': {
        const mediaId = typeof msg.id === 'string' ? msg.id : '';
        const fileId = typeof msg.fileId === 'string' ? msg.fileId : '';
        const name = typeof msg.name === 'string' ? msg.name : 'file';
        if (fileId === '') return;
        const pending = pendingFilesRef.current.get(mediaId);
        if (pending) pendingFilesRef.current.delete(mediaId);
        void (async () => {
          const blob = await downloadFile(baseUrl, token, fileId);
          if (blob === null) return;
          const url = URL.createObjectURL(blob);
          if (pending?.action === 'view') {
            setImagePreview(url);
            setImagePreviewName(name);
          } else {
            const a = document.createElement('a');
            a.href = url;
            a.download = name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
          }
        })();
        return;
      }
    }
  }, [baseUrl, token]);

  /** Open (and keep) the persistent pairing channel for this panel. */
  useEffect(() => {
    const channel = new Channel();
    channelRef.current = channel;
    channel.start(
      channelUrl(baseUrl),
      token,
      onChannelFrame,
      (reason) => setChannelClosed(reason),
    );
    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, [baseUrl, token, onChannelFrame]);

  const sendFrame = useCallback((json: string) => {
    channelRef.current?.send(json);
  }, []);

  /** Ask the device for an on-demand capture; chunks reassemble into `shot`. */
  function requestScreenshot() {
    chunksRef.current = [];
    totalRef.current = null;
    channelRef.current?.send(screenshotJson());
  }

  /** Start/stop the autonomous 1 fps screen stream (no session required). */
  function toggleAutoCapture() {
    const next = !autoCapturing;
    setAutoCapturing(next);
    if (!next) setLiveFrame(null);
    channelRef.current?.send(autoFrameJson(next));
  }

  /** Ask the device to upload a file; on `fileReady` it is previewed or saved. */
  function requestFile(f: FileRow, action: 'view' | 'download') {
    if (f.id === '') return;
    pendingFilesRef.current.set(f.id, { action, name: f.name || f.uri || 'file' });
    channelRef.current?.send(fileGetJson(f.id));
  }

  function closeImagePreview() {
    if (imagePreview !== null) URL.revokeObjectURL(imagePreview);
    setImagePreview(null);
  }

  /** Panel-created session: POST, then the device joins over the channel. */
  async function startMode(mode: string) {
    const created = await createSession(baseUrl, token, mode);
    if (created === null) return;
    channelRef.current?.send(sessionJoinJson(created.id, created.mode));
  }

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
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => void startMode('screen')}>Экран</button>
          <button type="button" onClick={() => void startMode('camera')}>Камера</button>
          <button type="button" onClick={() => void startMode('mic')}>Микрофон</button>
          <button type="button" onClick={() => void startMode('control')}>Управление</button>
          <button type="button" onClick={() => void startMode('files')}>Файлы</button>
          <button type="button" onClick={() => void startMode('sms')}>SMS</button>
          <button type="button" onClick={() => void startMode('contacts')}>Контакты</button>
          <button type="button" onClick={() => void startMode('history')}>Браузер</button>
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
      {channelClosed !== null && <p role="status" className="placeholder">Канал: {channelClosed}</p>}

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
              render={(stream) => (
                <div style={{ position: 'relative', width: '100%' }}>
                  <LiveVideo stream={stream} />
                  <ControlOverlay
                    screenW={firstView?.screenW ?? 1080}
                    screenH={firstView?.screenH ?? 2400}
                    onPoint={(x, y) => sendFrame(clickJson(x, y))}
                    onScroll={(dir, x, y) => sendFrame(scrollJson(x, y, dir))}
                  />
                  <button type="button" onClick={requestScreenshot}>Скриншот</button>
                </div>
              )}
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
          <h3>Уведомления</h3>
          {notifyLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {notifyLog.map((n) => (
                <li key={n.id}>
                  {n.time}
                  {n.title}
                  {n.body !== n.title ? ` — ${n.body}` : ''}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Буфер</h3>
          {clipLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {clipLog.map((c) => (
                <li key={c.id}>
                  {c.label}
                  {c.text}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Локация</h3>
          {locLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {locLog.map((l) => (
                <li key={l.id}>
                  {l.lat.toFixed(5)}, {l.lon.toFixed(5)} · {Math.round(l.age / 1000)} с
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Live экран</h3>
          <button type="button" onClick={toggleAutoCapture}>
            {autoCapturing ? 'Остановить' : 'Запустить'}
          </button>
          {autoCapturing && liveFrame === null ? (
            <p className="placeholder">ожидание кадра…</p>
          ) : liveFrame !== null ? (
            <img src={liveFrame} alt="Live экран" style={{ width: '100%', background: '#000' }} />
          ) : (
            <p className="placeholder">автозахват выключен</p>
          )}
        </article>
        <article className="tile">
          <h3>Файлы</h3>
          {files.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul className="file-list">
              {files.map((f, i) => (
                <li key={`f-${i}`}>
                  <span className="file-name" title={f.uri}>{f.name || f.uri || '(без имени)'}</span>
                  <span className="file-size">{formatBytes(f.size)}</span>
                  {f.mime.startsWith('image/') && (
                    <button type="button" onClick={() => requestFile(f, 'view')}>Показать</button>
                  )}
                  <button type="button" onClick={() => requestFile(f, 'download')}>Скачать</button>
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>SMS</h3>
          {smsLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {smsLog.map((s) => (
                <li key={s.id}>
                  {s.time} {s.address} — {s.body}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Контакты</h3>
          {contacts.length === 0 && calls.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <>
              {contacts.length > 0 && (
                <ul>
                  {contacts.map((c, i) => (
                    <li key={`ct-${i}`}>
                      {c.name} ({c.number})
                    </li>
                  ))}
                </ul>
              )}
              {calls.length > 0 && (
                <ul>
                  {calls.map((c, i) => (
                    <li key={`cl-${i}`}>
                      {c.number} · {Math.round(c.duration / 60)} мин
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </article>
        <article className="tile">
          <h3>Записи звонков</h3>
          {recordings.size === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {[...recordings.entries()].map(([number, rec]) => (
                <li key={number}>
                  <audio
                    controls
                    src={recordWavDataUrl(rec.chunks, 8000)}
                    style={{ width: '100%' }}
                  />
                  {number} · {rec.seconds} c
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Браузер</h3>
          {history.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {history.map((h, i) => (
                <li key={`h-${i}`}>
                  <span className="badge">{kindLabel(h.kind)}</span>{' '}
                  {h.browser ? `${h.browser} · ` : ''}
                  {h.title || h.url}
                  {h.title && h.url ? ` — ${h.url}` : ''}
                  {h.ts > 0 ? ` · ${new Date(h.ts).toLocaleString()}` : ''}
                </li>
              ))}
            </ul>
          )}
        </article>
        <article className="tile">
          <h3>Управление</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => sendFrame(globalJson('back'))}>Назад</button>
            <button type="button" onClick={() => sendFrame(globalJson('home'))}>Домой</button>
            <button type="button" onClick={() => sendFrame(globalJson('recents'))}>Recent</button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <input
              value={typeValue}
              onChange={(e) => setTypeValue(e.target.value)}
              placeholder="Текст для ввода"
              style={{ flex: '1 1 120px' }}
            />
            <button type="button" onClick={() => sendFrame(typeJson(typeValue))}>Ввести</button>
          </div>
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

      {shot !== null && (
        <div
          role="dialog"
          aria-label="Скриншот"
          onClick={() => setShot(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10,
            cursor: 'zoom-out',
          }}
        >
          <img
            src={shot}
            alt="Скриншот устройства"
            style={{ maxWidth: '90vw', maxHeight: '80vh', background: '#000' }}
          />
        </div>
      )}

      {imagePreview !== null && (
        <div
          role="dialog"
          aria-label="Просмотр файла"
          onClick={closeImagePreview}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10,
            cursor: 'zoom-out',
          }}
        >
          <img
            src={imagePreview}
            alt={imagePreviewName}
            style={{ maxWidth: '90vw', maxHeight: '80vh', background: '#000' }}
          />
        </div>
      )}
    </main>
  );
}
