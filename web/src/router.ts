export function parseRoute(hash: string): { page: string; id?: string } {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { page: parts[0] || 'dashboard', id: parts[1] };
}
