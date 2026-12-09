import { useEffect, useState, type ReactNode } from 'react';
import { signalUrl } from '../../api';
import { Receiver } from '../../webrtc';

export type ModeStatus = 'connecting' | 'failed' | null;

/** Owns one Receiver for a single mode, rendering live media from its own stream. */
export function ModeReceiver({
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
