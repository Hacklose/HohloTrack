import type { DeviceDiagnostic } from '../api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Heading } from '../components/Heading';
import type { AppSettings } from '../hooks/useAppSettings';

export interface ConnectPageProps {
  baseUrl: string;
  devices: DeviceDiagnostic[];
  onlineCount: number;
  settings: AppSettings;
  onLogout: () => void;
}

export function ConnectPage({ baseUrl, devices, onlineCount, settings, onLogout }: ConnectPageProps) {
  return (
    <>
      <Heading title="Подключение" description="Сопряжение устройства по коду." />
      <div className="settings">
        <Card className="stack">
          <h2>Текущее подключение</h2>
          <p>Сервер: <strong>{baseUrl}</strong></p>
          <p>Устройств сопряжено: {devices.length}</p>
          <p>В сети: {onlineCount}</p>
        </Card>
        <Card className="stack">
          <h2>Подключить другое устройство</h2>
          <p>Сопряжение однократное: новый код заменит текущую пару, а текущий сеанс будет завершён.</p>
          {settings.confirmReconnect ? (
            <div className="tile-btnrow">
              <Button variant="danger" onClick={onLogout}>Подтвердить и переподключиться</Button>
              <Button onClick={() => settings.setConfirmReconnect(false)}>Отмена</Button>
            </div>
          ) : (
            <div>
              <Button variant="default" onClick={() => settings.setConfirmReconnect(true)}>Подключить другое устройство</Button>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
