// Web client for the v1 API (server/app/v1/*). Pure functions + thin fetch wrappers.
// Consumed by the pairing / device-panel UI (Tasks 6-7). No React here.

export type PairResult = {
  code: string;
  participant_id: string;
  web_token: string;
  expires_at: string;
};

export type Device = {
  id: string;
  label: string;
  last_seen_at: string | null;
};

export type DeviceDiagnostic = Device & {
  /** Server-computed freshness flag (30s TTL on last_seen_at/collected_at). Optional for defensive parsing. */
  online?: boolean;
  latest_snapshot: unknown;
  active_session: unknown;
};

export type Diagnostics = {
  devices: DeviceDiagnostic[];
  events: unknown[];
};

/** Result of a diagnostics poll: success, an auth failure (→ logout), or any other failure. */
export type SessionResult = {
  id: string;
  device_id: string;
  mode: string;
  state: string;
};

export type DiagnosticsResult =
  | { status: 'ok'; data: Diagnostics }
  | { status: 'unauthorized' }
  | { status: 'error' };

/** Join a base URL (trailing slash tolerated) and an absolute path. */
export function apiUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, '') + path;
}

/** Signaling WS URL (the web token travels in the WS subprotocol, not the query string). */
export function signalUrl(baseUrl: string, sessionId: string): string {
  return apiUrl(baseUrl, '/api/v1/support-sessions/' + sessionId + '/signal');
}

/** Parse a support-session row (the create-session response); null on junk. */
export function parseSession(json: string): SessionResult | null {
  const data = parseJson(json);
  if (!isObject(data)) return null;
  const { id, device_id, mode, state } = data;
  if (
    typeof id !== 'string'
    || typeof device_id !== 'string'
    || typeof mode !== 'string'
    || typeof state !== 'string'
  ) return null;
  return { id, device_id, mode, state };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function parsePair(json: string): PairResult | null {
  const data = parseJson(json);
  if (!isObject(data)) return null;
  const { code, participant_id, web_token, expires_at } = data;
  if (
    typeof code !== 'string'
    || typeof participant_id !== 'string'
    || typeof web_token !== 'string'
    || typeof expires_at !== 'string'
  ) return null;
  return { code, participant_id, web_token, expires_at };
}

export function parseDevices(json: string): Device[] | null {
  const data = parseJson(json);
  if (!Array.isArray(data)) return null;
  const devices: Device[] = [];
  for (const item of data) {
    if (!isObject(item)) return null;
    if (typeof item.id !== 'string' || typeof item.label !== 'string') return null;
    if (item.last_seen_at !== null && typeof item.last_seen_at !== 'string') return null;
    devices.push({ id: item.id, label: item.label, last_seen_at: item.last_seen_at as string | null });
  }
  return devices;
}

export function parseDiagnostics(json: string): Diagnostics | null {
  const data = parseJson(json);
  if (!isObject(data)) return null;
  if (!Array.isArray(data.devices) || !Array.isArray(data.events)) return null;
  const devices: DeviceDiagnostic[] = [];
  for (const item of data.devices) {
    if (!isObject(item)) return null;
    if (typeof item.id !== 'string' || typeof item.label !== 'string') return null;
    if (item.last_seen_at !== null && typeof item.last_seen_at !== 'string') return null;
    devices.push({
      id: item.id,
      label: item.label,
      last_seen_at: item.last_seen_at as string | null,
      online: typeof item.online === 'boolean' ? item.online : undefined,
      latest_snapshot: item.latest_snapshot,
      active_session: item.active_session,
    });
  }
  return { devices, events: data.events };
}

async function jsonOrNull(res: Response): Promise<string | null> {
  if (!res.ok) return null;
  try {
    return await res.text();
  } catch {
    return null;
  }
}

/** POST /api/v1/pair (no auth). */
export async function pair(baseUrl: string): Promise<PairResult | null> {
  try {
    const res = await fetch(apiUrl(baseUrl, '/api/v1/pair'), { method: 'POST' });
    const text = await jsonOrNull(res);
    return text === null ? null : parsePair(text);
  } catch {
    return null;
  }
}

/** GET /api/v1/devices/me (Bearer web token). */
export async function listDevices(baseUrl: string, token: string): Promise<Device[] | null> {
  try {
    const res = await fetch(apiUrl(baseUrl, '/api/v1/devices/me'), {
      headers: { Authorization: 'Bearer ' + token },
    });
    const text = await jsonOrNull(res);
    return text === null ? null : parseDevices(text);
  } catch {
    return null;
  }
}

/** GET /api/v1/diagnostics (Bearer web token).
 *  Distinguishes success, 401 (auth expired/revoked → caller logs out), and any other failure. */
export async function diagnostics(baseUrl: string, token: string): Promise<DiagnosticsResult> {
  let res: Response;
  try {
    res = await fetch(apiUrl(baseUrl, '/api/v1/diagnostics'), {
      headers: { Authorization: 'Bearer ' + token },
    });
  } catch {
    return { status: 'error' };
  }
  if (res.status === 401) return { status: 'unauthorized' };
  if (!res.ok) return { status: 'error' };
  let text: string;
  try {
    text = await res.text();
  } catch {
    return { status: 'error' };
  }
  const parsed = parseDiagnostics(text);
  return parsed === null ? { status: 'error' } : { status: 'ok', data: parsed };
}

/** POST /api/v1/devices/me/support-sessions (Bearer web token, body {mode}). */
export async function createSession(
  baseUrl: string,
  token: string,
  mode: string,
): Promise<SessionResult | null> {
  try {
    const res = await fetch(apiUrl(baseUrl, '/api/v1/devices/me/support-sessions'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    const text = await jsonOrNull(res);
    return text === null ? null : parseSession(text);
  } catch {
    return null;
  }
}
/** Persistent pairing channel WS (web token travels in the subprotocol). */
export function channelUrl(baseUrl: string): string {
  return apiUrl(baseUrl, '/api/v1/channelsignal');
}

/** POST /api/v1/support-sessions/{sessionId}/end (Bearer token, JSON body {reason}). */
export async function endSession(
  baseUrl: string,
  token: string,
  sessionId: string,
  reason: string,
): Promise<boolean> {
  try {
    const res = await fetch(apiUrl(baseUrl, '/api/v1/support-sessions/' + sessionId + '/end'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The authenticated URL of a staged file (must be fetched with the Bearer header). */
export function fileUrl(baseUrl: string, fileId: string): string {
  return apiUrl(baseUrl, '/api/v1/files/' + fileId);
}

/** GET /api/v1/files/{fileId} (Bearer web token) → the raw bytes as a Blob (or null). */
export async function downloadFile(
  baseUrl: string,
  token: string,
  fileId: string,
): Promise<Blob | null> {
  try {
    const res = await fetch(fileUrl(baseUrl, fileId), {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}
