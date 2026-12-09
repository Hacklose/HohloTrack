import { Card } from '../ui/card';
import type { DeviceView } from '../../telemetry';

export function TelemetryTile({ selectedView }: { selectedView: DeviceView | null }) {
  return (
    <Card className="tile">
      <h3>Телеметрия</h3>
      {selectedView === null ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <dl>
          <dt>Сеть</dt>
          <dd>{selectedView.networkLabel}</dd>
          <dt>Заряд</dt>
          <dd>{selectedView.batteryLabel}</dd>
        </dl>
      )}
    </Card>
  );
}
