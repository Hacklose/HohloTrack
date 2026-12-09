import { Card } from '../ui/card';
import { journalEntries } from '../../telemetry';

export function JournalTile({ events }: { events: unknown[] }) {
  return (
    <Card className="tile">
      <h3>Журнал</h3>
      {events.length === 0 ? (
        <p className="placeholder">пусто</p>
      ) : (
        <ul>
          {journalEntries(events).map((line, i) => (
            <li key={`ev-${i}`}>{line}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
