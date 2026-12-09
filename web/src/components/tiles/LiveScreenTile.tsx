import { Card } from '../ui/card';
import { Button } from '../ui/button';

export function LiveScreenTile({
  autoCapturing,
  liveFrame,
  onToggle,
}: {
  autoCapturing: boolean;
  liveFrame: string | null;
  onToggle: () => void;
}) {
  return (
    <Card className="tile">
      <h3>Live экран</h3>
      <div className="tile-btnrow">
        <Button onClick={onToggle}>{autoCapturing ? 'Остановить' : 'Запустить'}</Button>
      </div>
      {autoCapturing && liveFrame === null ? (
        <p className="placeholder">ожидание кадра…</p>
      ) : liveFrame !== null ? (
        <img src={liveFrame} alt="Live экран" />
      ) : (
        <p className="placeholder">автозахват выключен</p>
      )}
    </Card>
  );
}
