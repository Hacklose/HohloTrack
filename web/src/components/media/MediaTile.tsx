import type { ReactNode } from 'react';
import { Card } from '../ui/card';

export function MediaTile({ title, active, children }: { title: string; active: boolean; children?: ReactNode }) {
  const hasMedia = children != null && children !== false;
  return (
    <Card className="tile">
      <h3>{title}</h3>
      {hasMedia ? (
        children
      ) : active ? (
        <p className="live">сеанс активен</p>
      ) : (
        <p className="placeholder">ожидает сеанс</p>
      )}
    </Card>
  );
}
