import { useCallback, useEffect, useRef, useState } from 'react';
import { channelUrl, createSession, downloadFile, endSession } from '../api';
import { Channel } from '../channel';
import {
  assembleScreenshot,
  autoFrameJson,
  fileGetJson,
  screenshotJson,
  sessionJoinJson,
} from '../control';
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
} from '../frames';
import { pushCapped } from '../telemetry';
import { Receiver } from '../webrtc';
import { isObject } from '../utils';
import type {
  ActiveSession,
  ClipEntry,
  LocEntry,
  NotifyEntry,
  PendingFile,
  Recording,
  SmsEntry,
  TextEntry,
} from '../types';

/** After this many identical notifications (same app+title+body), further ones are dropped. */
const NOTIFY_DEDUP_LIMIT = 3;

/** After this many identical coordinates, the tile shows "waiting for changes" instead of spamming. */
const LOC_DEDUP_LIMIT = 3;

export function useDeviceSession(baseUrl: string, token: string, sessionsById: Map<string, ActiveSession>) {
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
  const [locUnchanged, setLocUnchanged] = useState(false);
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
  /** content -> times seen; identical notifications beyond [NOTIFY_DEDUP_LIMIT] are dropped. */
  const notifyDedupRef = useRef(new Map<string, number>());
  /** Last coordinate key + how many times it has arrived; drives the "unchanged" hint. */
  const locDedupRef = useRef<{ key: string; count: number } | null>(null);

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
        const app = typeof msg.app === 'string' ? msg.app : '';
        const title = typeof msg.title === 'string' ? msg.title : '';
        const body = typeof msg.body === 'string' ? msg.body : title;
        const counts = notifyDedupRef.current;
        const key = app + '\u0000' + title + '\u0000' + body;
        const seen = (counts.get(key) ?? 0) + 1;
        if (seen > NOTIFY_DEDUP_LIMIT) return; // already shown 3 times; suppress further copies
        counts.set(key, seen);
        if (counts.size > 500) counts.clear();
        const entry: NotifyEntry = {
          id: notifySeqRef.current++,
          app,
          title,
          body,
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
          const key = `${fix.lat},${fix.lon}`;
          const prev = locDedupRef.current;
          if (prev !== null && prev.key === key) {
            prev.count += 1;
          } else {
            locDedupRef.current = { key, count: 1 };
          }
          const count = locDedupRef.current?.count ?? 1;
          if (count > LOC_DEDUP_LIMIT) {
            setLocUnchanged(true); // same place repeatedly; wait for a real move
            return;
          }
          setLocUnchanged(count >= LOC_DEDUP_LIMIT);
          const entry: LocEntry = { id: locSeqRef.current++, lat: fix.lat, lon: fix.lon, age: fix.age };
          setLocLog((prevLog) => pushCapped(prevLog, entry, 20));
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

  /** Stop one live session (screen/camera/mic) without touching the others. */
  async function stopMode(sessionId: string) {
    const s = sessionsById.get(sessionId);
    if (s) {
      const receiver = receiversRef.current.get(s.mode);
      receiver?.stop('user_stopped');
      receiversRef.current.delete(s.mode);
    }
    await endSession(baseUrl, token, sessionId, 'user_stopped');
  }

  const resetLogs = useCallback(() => {
    setTextLog([]);
    setTextEvents([]);
    setClosedReason(null);
  }, []);

  return {
    textLog,
    textEvents,
    closedReason,
    notifyLog,
    shot,
    liveFrame,
    autoCapturing,
    channelClosed,
    typeValue,
    setTypeValue,
    clipLog,
    locLog,
    locUnchanged,
    files,
    imagePreview,
    imagePreviewName,
    smsLog,
    contacts,
    calls,
    history,
    recordings,
    register,
    unregister,
    onText,
    onClosed,
    sendFrame,
    requestScreenshot,
    toggleAutoCapture,
    requestFile,
    closeImagePreview,
    startMode,
    handleEnd,
    stopMode,
    setShot,
    resetLogs,
  };
}

export type DeviceSession = ReturnType<typeof useDeviceSession>;
