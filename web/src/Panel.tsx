import { useEffect, useRef, type ReactNode } from 'react';
import { Card } from './components/ui/card';
import { Heading } from './components/Heading';
import { normalizeDevice } from './telemetry';
import type { ActiveSession, PanelProps } from './types';
import { useAppSettings } from './hooks/useAppSettings';
import { useDiagnostics } from './hooks/useDiagnostics';
import { useDeviceSession } from './hooks/useDeviceSession';
import { useActiveSessions } from './hooks/useActiveSessions';
import { Shell } from './layouts/Shell';
import { DashboardPage } from './pages/DashboardPage';
import { DevicesPage } from './pages/DevicesPage';
import { DevicePage } from './pages/DevicePage';
import { ActivityPage } from './pages/ActivityPage';
import { SettingsPage } from './pages/SettingsPage';
import { ConnectPage } from './pages/ConnectPage';

export function Panel({ baseUrl, token, onLogout }: PanelProps) {
  const sessionEndedRef = useRef<() => void>(() => {});
  const { data, failed } = useDiagnostics(baseUrl, token, onLogout, () => sessionEndedRef.current());
  const settings = useAppSettings();

  const devices = data?.devices ?? [];
  const events = data?.events ?? [];
  const selected = settings.route.id ? devices.find((d) => d.id === settings.route.id) ?? devices[0] : devices[0];
  const selectedView = selected ? normalizeDevice(selected) : null;
  const activeSessions = useActiveSessions(baseUrl, token);
  const screenSession = activeSessions.find((s) => s.mode === 'screen');
  const cameraSession = activeSessions.find((s) => s.mode === 'camera');
  const micSession = activeSessions.find((s) => s.mode === 'mic');
  const sessionsById = new Map<string, ActiveSession>();
  for (const s of activeSessions) sessionsById.set(s.id, s);
  const hasActiveSession = sessionsById.size > 0;
  const onlineCount = devices.filter((d) => normalizeDevice(d).online).length;

  const session = useDeviceSession(baseUrl, token, sessionsById);

  useEffect(() => {
    sessionEndedRef.current = session.resetLogs;
  }, [session.resetLogs]);

  function changeDevice(id: string) {
    location.hash = '/devices/' + id;
  }

  let content: ReactNode;
  if (data === null && !failed) {
    content = <p className="loading">Загрузка…</p>;
  } else if (failed && data === null) {
    content = (
      <Card className="stack">
        <h2>Сервер недоступен</h2>
        <p>Не удалось получить данные с сервера. Повторная попытка выполняется автоматически.</p>
      </Card>
    );
  } else {
    switch (settings.route.page) {
      case 'devices': {
        if (settings.route.id) {
          content = selected ? (
            <DevicePage
              baseUrl={baseUrl}
              token={token}
              devices={devices}
              selected={selected}
              selectedView={selectedView}
              hasActiveSession={hasActiveSession}
              screenSession={screenSession}
              cameraSession={cameraSession}
              micSession={micSession}
              events={events}
              session={session}
              changeDevice={changeDevice}
            />
          ) : (
            <Heading title="Устройство не найдено" description="Нет сопряжённых устройств." />
          );
        } else {
          content = <DevicesPage devices={devices} />;
        }
        break;
      }
      case 'activity':
        content = <ActivityPage events={events} />;
        break;
      case 'settings':
        content = <SettingsPage settings={settings} onLogout={onLogout} />;
        break;
      case 'connect':
        content = (
          <ConnectPage
            baseUrl={baseUrl}
            devices={devices}
            onlineCount={onlineCount}
            settings={settings}
            onLogout={onLogout}
          />
        );
        break;
      case 'dashboard':
      default:
        content = (
          <DashboardPage
            devices={devices}
            onlineCount={onlineCount}
            sessionCount={sessionsById.size}
            hasActiveSession={hasActiveSession}
            events={events}
          />
        );
        break;
    }
  }

  return (
    <Shell
      settings={settings}
      content={content}
      onLogout={onLogout}
      failed={failed}
      hasData={data !== null}
      closedReason={session.closedReason}
      channelClosed={session.channelClosed}
      shot={session.shot}
      onCloseShot={() => session.setShot(null)}
      imagePreview={session.imagePreview}
      imagePreviewName={session.imagePreviewName}
      onCloseImagePreview={session.closeImagePreview}
    />
  );
}
