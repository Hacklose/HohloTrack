import { Card } from '../ui/card';
import type { ContactRow, CallRow } from '../../frames';

export function ContactsTile({
  contacts,
  calls,
}: {
  contacts: ContactRow[];
  calls: CallRow[];
}) {
  return (
    <Card className="tile">
      <h3>Контакты</h3>
      {contacts.length === 0 && calls.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <>
          {contacts.length > 0 && (
            <ul>
              {contacts.map((c, i) => (
                <li key={`ct-${i}`}>
                  {c.name} ({c.number})
                </li>
              ))}
            </ul>
          )}
          {calls.length > 0 && (
            <ul>
              {calls.map((c, i) => (
                <li key={`cl-${i}`}>
                  {c.number} · {Math.round(c.duration / 60)} мин
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
