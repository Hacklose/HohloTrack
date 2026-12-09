import { Card } from '../ui/card';
import { recordWavDataUrl } from '../../record';
import type { Recording } from '../../types';

export function RecordingsTile({ recordings }: { recordings: Map<string, Recording> }) {
  return (
    <Card className="tile">
      <h3>Записи звонков</h3>
      {recordings.size === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul>
          {[...recordings.entries()].map(([number, rec]) => (
            <li key={number}>
              <audio controls src={recordWavDataUrl(rec.chunks, 8000)} />
              {number} · {rec.seconds} c
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
