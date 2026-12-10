import { useEffect, useRef, useState } from 'react';
import { fetchActiveSessions, toActiveSessions } from '../activeSessions';
import type { ActiveSession } from '../types';

/** Poll the live support-sessions list so the panel shows every concurrent mode
 *  (screen/camera/mic) at once, not just the single session diagnostics reports. */
export function useActiveSessions(baseUrl: string, token: string): ActiveSession[] {
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const baseUrlRef = useRef(baseUrl);
  const tokenRef = useRef(token);
  baseUrlRef.current = baseUrl;
  tokenRef.current = token;

  useEffect(() => {
    let active = true;
    let timer: number | null = null;

    async function poll() {
      try {
        const rows = await fetchActiveSessions(baseUrlRef.current, tokenRef.current);
        if (active) setSessions(toActiveSessions(rows));
      } catch {
        // Keep the last known sessions on a transient poll failure.
      }
      if (active) {
        timer = window.setTimeout(() => { void poll(); }, 3000);
      }
    }
    void poll();

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  return sessions;
}
