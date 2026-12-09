import { journalEntries } from '../telemetry';

export function Journal({ events, limit }: { events: unknown[]; limit?: number }) {
  const lines = journalEntries(events);
  const shown = limit ? lines.slice(0, limit) : lines;
  if (shown.length === 0) return <p className="empty">Нет событий</p>;
  return (
    <div className="stack">
      {shown.map((line, i) => (
        <div className="event" key={i}>
          <div>{line}</div>
        </div>
      ))}
    </div>
  );
}
