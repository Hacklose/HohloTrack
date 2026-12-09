import { useEffect, useRef, useState } from 'react';
import { diagnostics, type Diagnostics } from '../api';
import { activeSessionsByMode } from '../utils';

export function useDiagnostics(
  baseUrl: string,
  token: string,
  onLogout: () => void,
  onSessionEnded: () => void,
): { data: Diagnostics | null; failed: boolean } {
  const [data, setData] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);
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
            onSessionEnded();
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

  return { data, failed };
}
