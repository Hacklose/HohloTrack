import { Card } from '../ui/card';
import type { LocEntry } from '../../types';

export function LocationTile({ locLog, unchanged }: { locLog: LocEntry[]; unchanged: boolean }) {
  return (
    <Card className="tile">
      <h3>Локация</h3>
      {locLog.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul>
          {locLog.map((l) => (
            <li key={l.id}>
              {l.lat.toFixed(5)}, {l.lon.toFixed(5)} · {Math.round(l.age / 1000)} с
            </li>
          ))}
        </ul>
      )}
      {unchanged && (
        <p className="placeholder">геолокация не меняется, жду когда будут изменения</p>
      )}
    </Card>
  );
}
