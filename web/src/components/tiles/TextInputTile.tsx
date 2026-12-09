import { Card } from '../ui/card';
import type { TextEntry } from '../../types';

export function TextInputTile({ textLog }: { textLog: TextEntry[] }) {
  return (
    <Card className="tile">
      <h3>Тестовый ввод</h3>
      {textLog.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul>
          {textLog.map((e) => (
            <li key={e.id}>{e.text}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
