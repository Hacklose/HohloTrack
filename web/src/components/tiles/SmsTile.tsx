import { Card } from '../ui/card';
import type { SmsEntry } from '../../types';

export function SmsTile({ smsLog }: { smsLog: SmsEntry[] }) {
  return (
    <Card className="tile">
      <h3>SMS</h3>
      {smsLog.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul>
          {smsLog.map((s) => (
            <li key={s.id}>
              {s.time} {s.address} — {s.body}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
