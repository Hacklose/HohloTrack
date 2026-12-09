import { Card } from '../ui/card';
import { kindLabel } from '../../utils';
import type { HistoryRow } from '../../frames';

export function BrowserTile({ history }: { history: HistoryRow[] }) {
  return (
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
  );
}
