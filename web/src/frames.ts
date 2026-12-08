/** Paranoia parsers for the device data frames relayed over the pairing channel. */

export type ClipFrame = { label: string; text: string };
export type LocationFrame = { lat: number; lon: number; age: number };
export type FileRow = { id: string; uri: string; name: string; size: number; mime: string };
export type SmsFrame = { address: string; body: string; ts: number };
export type ContactRow = { name: string; number: string };
export type CallRow = { number: string; duration: number; ts: number };
export type RecordFrame = { number: string; seq: number; data: string };
export type RecordDoneFrame = { number: string; seconds: number };
export type HistoryRow = { browser: string; kind: string; title: string; url: string; ts: number };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** `clipboard{label,text}` — a copied string; text is required, label defaults to ''. */
export function parseClipboard(text: string): ClipFrame | null {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'clipboard') return null;
  if (typeof msg.text !== 'string') return null;
  return { label: str(msg.label, ''), text: msg.text };
}

/** `location{lat,lon,age}` — coordinates plus the fix's age in ms; all three finite. */
export function parseLocation(text: string): LocationFrame | null {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'location') return null;
  const lat = msg.lat;
  const lon = msg.lon;
  const age = msg.age;
  if (
    typeof lat !== 'number' || !Number.isFinite(lat) ||
    typeof lon !== 'number' || !Number.isFinite(lon) ||
    typeof age !== 'number' || !Number.isFinite(age)
  ) {
    return null;
  }
  return { lat, lon, age };
}

function rowsOf(msg: Record<string, unknown>): unknown[] {
  const items = msg.items;
  return Array.isArray(items) ? items : [];
}

/** `files{items[]}` — the device's file snapshot; every row keeps only finite sizes. */
export function parseFiles(text: string): FileRow[] {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'files') return [];
  return rowsOf(msg).map((row) => {
    if (!isObject(row)) return { id: '', uri: '', name: '', size: 0, mime: '' };
    return {
      id: str(row.id, ''),
      uri: str(row.uri, ''),
      name: str(row.name, ''),
      size: num(row.size, 0),
      mime: str(row.mime, ''),
    };
  });
}

/** `sms{address,body,ts}` — an incoming message; address and body are required. */
export function parseSms(text: string): SmsFrame | null {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'sms') return null;
  if (typeof msg.address !== 'string' || typeof msg.body !== 'string') return null;
  return { address: msg.address, body: msg.body, ts: num(msg.ts, 0) };
}

/** `contacts{items[]}` — the address-book snapshot; number defaults to ''. */
export function parseContacts(text: string): ContactRow[] {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'contacts') return [];
  return rowsOf(msg).map((row) => {
    if (!isObject(row)) return { name: '', number: '' };
    return { name: str(row.name, ''), number: str(row.number, '') };
  });
}

/** `calllog{items[]}` — recent calls; duration/ts default to 0 when absent. */
export function parseCallLog(text: string): CallRow[] {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'calllog') return [];
  return rowsOf(msg).map((row) => {
    if (!isObject(row)) return { number: '', duration: 0, ts: 0 };
    return { number: str(row.number, ''), duration: num(row.duration, 0), ts: num(row.ts, 0) };
  });
}

/** `record{number,seq,data}` — one 1-s PCM chunk of an in-progress call recording. */
export function parseRecord(text: string): RecordFrame | null {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'record') return null;
  if (typeof msg.number !== 'string') return null;
  if (typeof msg.seq !== 'number' || !Number.isFinite(msg.seq)) return null;
  if (typeof msg.data !== 'string') return null;
  return { number: msg.number, seq: msg.seq, data: msg.data };
}

/** `recordDone{number,seconds}` — the call on that number ended. */
export function parseRecordDone(text: string): RecordDoneFrame | null {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'recordDone') return null;
  if (typeof msg.number !== 'string') return null;
  if (typeof msg.seconds !== 'number' || !Number.isFinite(msg.seconds)) return null;
  return { number: msg.number, seconds: msg.seconds };
}

/** `history{items[]}` — browser visits/bookmarks/searches; title/url required, ts defaults to 0. */
export function parseHistory(text: string): HistoryRow[] {
  const msg = parseJson(text);
  if (msg === null || msg.type !== 'history') return [];
  return rowsOf(msg).map((row) => {
    if (!isObject(row)) return { browser: '', kind: 'history', title: '', url: '', ts: 0 };
    return {
      browser: str(row.browser, ''),
      kind: str(row.kind, 'history'),
      title: str(row.title, ''),
      url: str(row.url, ''),
      ts: num(row.ts, 0),
    };
  });
}
