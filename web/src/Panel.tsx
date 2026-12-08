import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Smartphone,
  History,
  Settings as Gear,
  Menu,
  PanelLeftClose,
  LogOut,
  ArrowRight,
  Search,
  HelpCircle,
  MonitorSmartphone,
} from 'lucide-react';
import {
  channelUrl,
  createSession,
  diagnostics,
  downloadFile,
  endSession,
  signalUrl,
  type DeviceDiagnostic,
  type Diagnostics,
} from './api';
import { Channel } from './channel';
import {
  assembleScreenshot,
  autoFrameJson,
  clickJson,
  fileGetJson,
  globalJson,
  mapVideoTap,
  screenshotJson,
  scrollDir,
  scrollJson,
  sessionJoinJson,
  typeJson,
} from './control';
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
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';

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

const NAV = [
  ['dashboard', 'Обзор', LayoutDashboard],
  ['devices', 'Устройства', Smartphone],
  ['connect', 'Подключение', MonitorSmartphone],
  ['activity', 'История', History],
  ['settings', 'Настройки', Gear],
] as const;

function parseRoute(hash: string): { page: string; id?: string } {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { page: parts[0] || 'dashboard', id: parts[1] };
}

const Brand = () => (
  <a href="#/dashboard" className="brand">
    <span className="brandmark">H</span>
    <span>HohloTrack</span>
  </a>
);

function Heading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <Card className="metric">
      <small>{label}</small>
      <strong>{value}</strong>
      <small>{detail}</small>
    </Card>
  );
}

function Journal({ events, limit }: { events: unknown[]; limit?: number }) {
  const lines = journalEntries(events);
  const shown = limit ? lines.slice(0, limit) : lines;
  if (shown.length === 0) return <p className="empty">Нет событий</p>;
  return (
    <div className="stack">
      {shown.map((line, i) => (
        <div className="event" key={i}>
          <div>{line}</div>
        </div>
      ))}
    </div>
  );
}

function DeviceTable({ devices }: { devices: DeviceDiagnostic[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'online' | 'offline'>('all');
  const rows = devices.filter((d) => {
    const v = normalizeDevice(d);
    if (filter === 'online' && !v.online) return false;
    if (filter === 'offline' && v.online) return false;
    return d.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  });
  return (
    <section className="section">
      <div className="row">
        <h2>Устройства</h2>
        <div className="toolbar">
          <input
            className="input"
            aria-label="Поиск устройств"
            placeholder="Поиск по названию…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Фильтр статуса"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | 'online' | 'offline')}
          >
            <option value="all">Статус: все</option>
            <option value="online">В сети</option>
            <option value="offline">Не в сети</option>
          </select>
        </div>
      </div>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              {['Устройство', 'Статус', 'Сеть', 'Заряд', 'Действия'].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const v = normalizeDevice(d);
              return (
                <tr key={d.id}>
                  <td>
                    <strong>{d.label}</strong>
                  </td>
                  <td>
                    <span className={'status ' + (v.online ? 'online' : '')}>
                      {v.online ? 'В сети' : 'Не в сети'}
                    </span>
                  </td>
                  <td>{v.networkLabel}</td>
                  <td>{v.batteryLabel}</td>
                  <td>
                    <a className="link" href={'#/devices/' + d.id}>
                      Открыть <ArrowRight size={14} />
                    </a>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">Устройства не найдены</td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="tablefoot">Показано {rows.length} из {devices.length}</div>
      </div>
    </section>
  );
}

function MediaTile({ title, active, children }: { title: string; active: boolean; children?: ReactNode }) {
  const hasMedia = children != null && children !== false;
  return (
    <Card className="tile">
      <h3>{title}</h3>
      {hasMedia ? (
        children
      ) : active ? (
        <p className="live">сеанс активен</p>
      ) : (
        <p className="placeholder">ожидает сеанс</p>
      )}
    </Card>
  );
}

function LiveVideo({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted />;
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
  return <audio ref={ref} autoPlay />;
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

const MODES = [
  ['screen', 'Экран'],
  ['camera', 'Камера'],
  ['mic', 'Микрофон'],
  ['control', 'Управление'],
  ['files', 'Файлы'],
  ['sms', 'SMS'],
  ['contacts', 'Контакты'],
  ['history', 'Браузер'],
] as const;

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
  const [hash, setHash] = useState(() => location.hash);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('companion.theme') as 'dark' | 'light') || 'dark',
  );
  const [density, setDensity] = useState<'comfortable' | 'compact'>(
    () => (localStorage.getItem('companion.density') as 'comfortable' | 'compact') || 'comfortable',
  );
  const [modal, setModal] = useState<'command' | 'help' | null>(null);
  const [commandQuery, setCommandQuery] = useState('');
  const [confirmReconnect, setConfirmReconnect] = useState(false);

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

  const route = parseRoute(hash);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('companion.theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('companion.density', density);
  }, [density]);

  useEffect(() => {
    const onHash = () => {
      setHash(location.hash);
      setMenu(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandQuery('');
        setModal('command');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
  const selected = route.id ? devices.find((d) => d.id === route.id) ?? devices[0] : devices[0];
  const selectedView = selected ? normalizeDevice(selected) : null;
  const activeSessions = activeSessionsByMode(devices);
  const screenSession = activeSessions.get('screen');
  const cameraSession = activeSessions.get('camera');
  const micSession = activeSessions.get('mic');
  const sessionsById = new Map<string, ActiveSession>();
  for (const s of activeSessions.values()) sessionsById.set(s.id, s);
  const hasActiveSession = sessionsById.size > 0;
  const onlineCount = devices.filter((d) => normalizeDevice(d).online).length;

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

  function changeDevice(id: string) {
    location.hash = '/devices/' + id;
  }

  function changeTheme(value: string) {
    setTheme(value === 'light' ? 'light' : 'dark');
  }

  function changeDensity(value: string) {
    setDensity(value === 'compact' ? 'compact' : 'comfortable');
  }

  const devicePage = selected ? (
    <>
      <Heading
        title={selected.label}
        description={`${selectedView?.online ? 'В сети' : 'Не в сети'} · управление устройством`}
      />
      {devices.length > 1 && (
        <select
          className="switch"
          aria-label="Выбрать устройство"
          value={selected.id}
          onChange={(e) => changeDevice(e.target.value)}
        >
          {devices.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
      )}
      <div className="modebar">
        {MODES.map(([mode, label]) => (
          <Button key={mode} onClick={() => void startMode(mode)}>{label}</Button>
        ))}
        {hasActiveSession && (
          <Button variant="danger" onClick={() => void handleEnd()}>Завершить сеанс</Button>
        )}
      </div>

      <div className="live-row">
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
                <div className="mediabox">
                  <LiveVideo stream={stream} />
                  <ControlOverlay
                    screenW={selectedView?.screenW ?? 1080}
                    screenH={selectedView?.screenH ?? 2400}
                    onPoint={(x, y) => sendFrame(clickJson(x, y))}
                    onScroll={(dir, x, y) => sendFrame(scrollJson(x, y, dir))}
                  />
                  <Button onClick={requestScreenshot}>Скриншот</Button>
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
      </div>

      <div className="tiles">
        <Card className="tile">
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
        </Card>
        <Card className="tile">
          <h3>Уведомления</h3>
          {notifyLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {notifyLog.map((n) => (
                <li key={n.id}>
                  {n.time} {n.title}
                  {n.body !== n.title ? ` — ${n.body}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Буфер</h3>
          {clipLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {clipLog.map((c) => (
                <li key={c.id}>
                  {c.label} {c.text}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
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
        </Card>
        <Card className="tile">
          <h3>Live экран</h3>
          <div className="tile-btnrow">
            <Button onClick={toggleAutoCapture}>{autoCapturing ? 'Остановить' : 'Запустить'}</Button>
          </div>
          {autoCapturing && liveFrame === null ? (
            <p className="placeholder">ожидание кадра…</p>
          ) : liveFrame !== null ? (
            <img src={liveFrame} alt="Live экран" />
          ) : (
            <p className="placeholder">автозахват выключен</p>
          )}
        </Card>
        <Card className="tile">
          <h3>Файлы</h3>
          {files.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul className="file-list">
              {files.map((f, i) => (
                <li key={`f-${i}`} className="file-item">
                  <span className="file-name" title={f.uri}>{f.name || f.uri || '(без имени)'}</span>
                  <span className="file-size">{formatBytes(f.size)}</span>
                  {f.mime.startsWith('image/') && (
                    <Button onClick={() => requestFile(f, 'view')}>Показать</Button>
                  )}
                  <Button onClick={() => requestFile(f, 'download')}>Скачать</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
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
        </Card>
        <Card className="tile">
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
        </Card>
        <Card className="tile">
          <h3>Записи звонков</h3>
          {recordings.size === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {[...recordings.entries()].map(([number, rec]) => (
                <li key={number}>
                  <audio controls src={recordWavDataUrl(rec.chunks, 8000)} />
                  {number} · {rec.seconds} c
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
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
        </Card>
        <Card className="tile">
          <h3>Управление</h3>
          <div className="tile-btnrow">
            <Button onClick={() => sendFrame(globalJson('back'))}>Назад</Button>
            <Button onClick={() => sendFrame(globalJson('home'))}>Домой</Button>
            <Button onClick={() => sendFrame(globalJson('recents'))}>Recent</Button>
          </div>
          <div className="tile-inputrow">
            <input
              className="input"
              value={typeValue}
              onChange={(e) => setTypeValue(e.target.value)}
              placeholder="Текст для ввода"
            />
            <Button onClick={() => sendFrame(typeJson(typeValue))}>Ввести</Button>
          </div>
        </Card>
        <Card className="tile">
          <h3>Телеметрия</h3>
          {selectedView === null ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <dl>
              <dt>Сеть</dt>
              <dd>{selectedView.networkLabel}</dd>
              <dt>Заряд</dt>
              <dd>{selectedView.batteryLabel}</dd>
            </dl>
          )}
        </Card>
        <Card className="tile">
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
        </Card>
      </div>
    </>
  ) : (
    <Heading title="Устройство не найдено" description="Нет сопряжённых устройств." />
  );

  let content: ReactNode;
  if (data === null && !failed) {
    content = <p className="loading">Загрузка…</p>;
  } else if (failed && data === null) {
    content = (
      <Card className="stack">
        <h2>Сервер недоступен</h2>
        <p>Не удалось получить данные с сервера. Повторная попытка выполняется автоматически.</p>
      </Card>
    );
  } else {
    switch (route.page) {
      case 'devices': {
        if (route.id) {
          content = devicePage;
        } else {
          content = (
            <>
              <Heading
                title="Устройства"
                description="Сопряжённые устройства и их состояние."
                action={
                  <Button asChild variant="default">
                    <a href="#/connect">+ Подключить устройство</a>
                  </Button>
                }
              />
              <DeviceTable devices={devices} />
            </>
          );
        }
        break;
      }
      case 'activity':
        content = (
          <>
            <Heading title="История" description="Журнал событий устройства." />
            <Card>
              <Journal events={events} />
            </Card>
          </>
        );
        break;
      case 'settings':
        content = (
          <>
            <Heading title="Настройки" description="Локальные предпочтения интерфейса." />
            <div className="settings">
              <Card className="stack">
                <h2>Внешний вид</h2>
                <label>
                  Тема
                  <select value={theme} onChange={(e) => changeTheme(e.target.value)}>
                    <option value="dark">Тёмная MONO</option>
                    <option value="light">Светлая</option>
                  </select>
                </label>
                <label>
                  Плотность таблиц
                  <select value={density} onChange={(e) => changeDensity(e.target.value)}>
                    <option value="comfortable">Обычная</option>
                    <option value="compact">Компактная</option>
                  </select>
                </label>
              </Card>
              <Card className="stack">
                <h2>Сеанс</h2>
                <p>Сопряжение выполнено. Выйти — значит удалить локальный токен и вернуться к подключению.</p>
                <div>
                  <Button variant="danger" onClick={onLogout}>Выйти</Button>
                </div>
              </Card>
            </div>
          </>
        );
        break;
      case 'connect':
        content = (
          <>
            <Heading title="Подключение" description="Сопряжение устройства по коду." />
            <div className="settings">
              <Card className="stack">
                <h2>Текущее подключение</h2>
                <p>Сервер: <strong>{baseUrl}</strong></p>
                <p>Устройств сопряжено: {devices.length}</p>
                <p>В сети: {onlineCount}</p>
              </Card>
              <Card className="stack">
                <h2>Подключить другое устройство</h2>
                <p>Сопряжение однократное: новый код заменит текущую пару, а текущий сеанс будет завершён.</p>
                {confirmReconnect ? (
                  <div className="tile-btnrow">
                    <Button variant="danger" onClick={onLogout}>Подтвердить и переподключиться</Button>
                    <Button onClick={() => setConfirmReconnect(false)}>Отмена</Button>
                  </div>
                ) : (
                  <div>
                    <Button variant="default" onClick={() => setConfirmReconnect(true)}>Подключить другое устройство</Button>
                  </div>
                )}
              </Card>
            </div>
          </>
        );
        break;
      case 'dashboard':
      default:
        content = (
          <>
            <Heading
              title="Обзор"
              description="Состояние сопряжённых устройств и активность."
              action={
                <Button asChild variant="default">
                  <a href="#/connect">+ Подключить устройство</a>
                </Button>
              }
            />
            <div className="grid4">
              <Metric label="Устройства" value={String(devices.length).padStart(2, '0')} detail="Сопряжено" />
              <Metric label="В сети" value={String(onlineCount).padStart(2, '0')} detail="Онлайн сейчас" />
              <Metric label="Сеансы" value={String(sessionsById.size).padStart(2, '0')} detail="Активные потоки" />
              <Metric label="Доступ" value={hasActiveSession ? 'Активен' : 'Готов'} detail="Web token" />
            </div>
            <DeviceTable devices={devices} />
            <section className="section two">
              <Card>
                <h3>Недавние события</h3>
                <Journal events={events} limit={5} />
              </Card>
              <Card className="stack">
                <h3>Доступ и безопасность</h3>
                <p>Управление выполняется через сопряжение по коду на локальном сервере.</p>
                <a className="link" href="#/settings">Настройки безопасности <ArrowRight size={14} /></a>
              </Card>
            </section>
          </>
        );
        break;
    }
  }

  return (
    <>
      <div
        className={
          'shell'
          + (collapsed ? ' collapsed' : '')
          + (menu ? ' menu-open' : '')
          + (density === 'compact' ? ' compact' : '')
        }
      >
        <aside className="sidebar">
          <Brand />
          <nav className="nav" aria-label="Основное меню">
            <p className="nav-label">WORKSPACE</p>
            {NAV.map(([id, label, Icon]) => (
              <a
                key={id}
                href={'#/' + id}
                className={id === route.page ? 'active' : ''}
                aria-current={id === route.page ? 'page' : undefined}
                title={label}
              >
                <Icon size={16} />
                <span>{label}</span>
              </a>
            ))}
            <Button variant="ghost" onClick={() => setCollapsed(!collapsed)} aria-label="Свернуть меню">
              <PanelLeftClose size={16} />
              {!collapsed && <span>Свернуть</span>}
            </Button>
          </nav>
          <div className="account">
            <a href="#/settings">Мой аккаунт</a>
            <small>Сопряжённое устройство</small>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <div className="row">
              <Button className="mobile-toggle" variant="ghost" aria-label="Открыть меню" onClick={() => setMenu(!menu)}>
                <Menu size={16} />
              </Button>
              <span className="crumb">
                Рабочее пространство / {NAV.find((n) => n[0] === route.page)?.[1] || 'Обзор'}
              </span>
            </div>
            <div className="top-actions">
              <Button variant="ghost" onClick={() => { setCommandQuery(''); setModal('command'); }}>
                <Search size={16} /> Поиск <span className="kbd">Ctrl K</span>
              </Button>
              <Button variant="ghost" className="help" onClick={() => setModal('help')}>
                <HelpCircle size={16} /> Помощь
              </Button>
              <Button variant="ghost" onClick={onLogout}>
                <LogOut size={16} /> Выйти
              </Button>
            </div>
          </header>
          <main className="content">
            {failed && data !== null && (
              <p role="alert" className="panel-error">Связь потеряна. Повторная попытка выполняется автоматически.</p>
            )}
            {closedReason !== null && <p role="status" className="placeholder">{closedReason}</p>}
            {channelClosed !== null && <p role="status" className="placeholder">Канал: {channelClosed}</p>}
            {content}
          </main>
        </div>
      </div>

      {shot !== null && (
        <div role="dialog" aria-label="Скриншот" className="overlay" onClick={() => setShot(null)}>
          <img src={shot} alt="Скриншот устройства" />
        </div>
      )}

      {imagePreview !== null && (
        <div role="dialog" aria-label="Просмотр файла" className="overlay" onClick={closeImagePreview}>
          <img src={imagePreview} alt={imagePreviewName} />
        </div>
      )}

      {modal !== null && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <h3>{modal === 'command' ? 'Быстрый переход' : 'О приложении'}</h3>
              <Button variant="ghost" onClick={() => setModal(null)}>Закрыть</Button>
            </div>
            {modal === 'command' ? (
              <>
                <input
                  autoFocus
                  className="input"
                  style={{ marginTop: 12, width: '100%' }}
                  aria-label="Найти раздел"
                  value={commandQuery}
                  onChange={(e) => setCommandQuery(e.target.value)}
                />
                <div className="command-list">
                  {NAV.filter((n) => n[1].toLowerCase().includes(commandQuery.toLowerCase())).map(([id, label, Icon]) => (
                    <a key={id} href={'#/' + id} onClick={() => setModal(null)}>
                      <Icon size={16} /> {label}
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p className="note" style={{ marginTop: 12 }}>
                HohloTrack — панель управления сопряжённым Android-устройством: экран, камера, микрофон, файлы, SMS, контакты, браузер и записи звонков. Доступ — по коду сопряжения на локальном сервере. Отдельных аккаунтов нет: роль профиля выполняет сопряжение.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
