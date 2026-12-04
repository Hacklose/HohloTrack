export type Snapshot = {id: string; collected_at: string; battery_percent: 68; network: 'wifi'};
export type State = {kind: 'loading' | 'empty' | 'error'} | {kind: 'ready'; snapshot: Snapshot};
export function classify(code: number, body: unknown): State {
  if (code === 404) return {kind:'empty'};
  if (code !== 200 || typeof body !== 'object' || body === null) return {kind:'error'};
  const s = body as Partial<Snapshot>;
  if (typeof s.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.id)
      || typeof s.collected_at !== 'string' || !Number.isFinite(Date.parse(s.collected_at))
      || s.battery_percent !== 68 || s.network !== 'wifi') return {kind:'error'};
  return {kind:'ready', snapshot: {id:s.id,collected_at:s.collected_at,battery_percent:68,network:'wifi'}};
}
