import { Card } from '../ui/card';
import type { ClipEntry } from '../../types';

export function ClipboardTile({ clipLog }: { clipLog: ClipEntry[] }) {
  return (
    <Card className="tile">
      <h3>Буфер</h3>
      {clipLog.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul>
          {clipLog.map((c) => (
            <li key={c.id}>
              {c.label} {c.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
