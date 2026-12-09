import { Card } from '../ui/card';
import type { NotifyEntry } from '../../types';

export function NotificationsTile({ notifyLog }: { notifyLog: NotifyEntry[] }) {
  return (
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
  );
}
