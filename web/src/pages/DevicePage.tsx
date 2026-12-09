import type { ReactNode } from 'react';
import type { DeviceDiagnostic } from '../api';
import { clickJson, globalJson, scrollJson, typeJson } from '../control';
import type { DeviceView } from '../telemetry';
import { MODES } from '../config';
import type { ActiveSession } from '../types';
import { Button } from '../components/ui/button';
import { Heading } from '../components/Heading';
import { MediaTile } from '../components/media/MediaTile';
import { LiveVideo } from '../components/media/LiveVideo';
import { LiveAudio } from '../components/media/LiveAudio';
import { ControlOverlay } from '../components/media/ControlOverlay';
import { ModeReceiver } from '../components/media/ModeReceiver';
import type { DeviceSession } from '../hooks/useDeviceSession';
import { TextInputTile } from '../components/tiles/TextInputTile';
import { NotificationsTile } from '../components/tiles/NotificationsTile';
import { ClipboardTile } from '../components/tiles/ClipboardTile';
import { LocationTile } from '../components/tiles/LocationTile';
import { LiveScreenTile } from '../components/tiles/LiveScreenTile';
import { FilesTile } from '../components/tiles/FilesTile';
import { SmsTile } from '../components/tiles/SmsTile';
import { ContactsTile } from '../components/tiles/ContactsTile';
import { RecordingsTile } from '../components/tiles/RecordingsTile';
import { BrowserTile } from '../components/tiles/BrowserTile';
import { ControlTile } from '../components/tiles/ControlTile';
import { TelemetryTile } from '../components/tiles/TelemetryTile';
import { JournalTile } from '../components/tiles/JournalTile';

export interface DevicePageProps {
  baseUrl: string;
  token: string;
  devices: DeviceDiagnostic[];
  selected: DeviceDiagnostic;
  selectedView: DeviceView | null;
  hasActiveSession: boolean;
  screenSession: ActiveSession | undefined;
  cameraSession: ActiveSession | undefined;
  micSession: ActiveSession | undefined;
  events: unknown[];
  session: DeviceSession;
  changeDevice: (id: string) => void;
}

type UiState =
  | 'default'
  | 'loading'
  | 'empty'
  | 'offline'
  | 'awaiting_consent'
  | 'active'
  | 'permission_denied'
  | 'error'
  | 'completed';

/** Read the device's current `active_session.state` string ('' when absent). */
function readSessionState(selected: DeviceDiagnostic): string {
  const s = selected.active_session;
  if (typeof s === 'object' && s !== null) {
    const state = (s as Record<string, unknown>).state;
    if (typeof state === 'string') return state;
  }
  return '';
}

/** Map a backend session state onto the mockup's UI state vocabulary. */
function toUiState(state: string): UiState {
  switch (state) {
    case 'active': return 'active';
    case 'completed': return 'completed';
    case 'permission_denied': return 'permission_denied';
    case 'error': return 'error';
    case 'awaiting_consent':
    case 'draft':
    case 'consent':
      return 'awaiting_consent';
    default: return 'default';
  }
}

function stateLabel(state: UiState): string {
  switch (state) {
    case 'offline': return 'не в сети';
    case 'active': return 'активно';
    case 'empty': return 'пусто';
    case 'awaiting_consent': return 'ожидание согласия';
    case 'permission_denied': return 'доступ отклонён';
    case 'completed': return 'завершено';
    case 'error': return 'ошибка';
    case 'loading': return 'загрузка…';
    default: return 'готово';
  }
}

/** Data-section state: offline wins, else active vs empty by data presence. */
function dataState(online: boolean, hasData: boolean): UiState {
  if (!online) return 'offline';
  return hasData ? 'active' : 'empty';
}

function bannerFor(state: UiState): { cls: string; text: string } | null {
  switch (state) {
    case 'offline': return { cls: 'mut', text: 'Устройство не в сети. Действия будут недоступны до восстановления связи.' };
    case 'awaiting_consent': return { cls: 'warn', text: 'Ожидание согласия владельца устройства…' };
    case 'active': return { cls: 'suc', text: 'Сеанс активен — данные передаются в реальном времени.' };
    case 'permission_denied': return { cls: 'dng', text: 'Владелец отклонил доступ к этой функции.' };
    case 'error': return { cls: 'dng', text: 'Ошибка: не удалось установить соединение с устройством.' };
    case 'completed': return { cls: 'suc', text: 'Сеанс завершён.' };
    default: return null;
  }
}

function Section({ title, sub, state, children }: { title: string; sub?: string; state: UiState; children: ReactNode }) {
  return (
    <section className="section-group">
      <div className="section-head">
        <div>
          <h2>{title}</h2>
          {sub && <p className="ws-sub">{sub}</p>}
        </div>
        <span className={`state-chip ${state}`}>{stateLabel(state)}</span>
      </div>
      <div className="section-grid">{children}</div>
    </section>
  );
}

export function DevicePage({
  baseUrl,
  token,
  devices,
  selected,
  selectedView,
  hasActiveSession,
  screenSession,
  cameraSession,
  micSession,
  events,
  session,
  changeDevice,
}: DevicePageProps) {
  const {
    textLog,
    notifyLog,
    clipLog,
    locLog,
    liveFrame,
    autoCapturing,
    files,
    smsLog,
    contacts,
    calls,
    history,
    recordings,
    typeValue,
    setTypeValue,
    register,
    unregister,
    onText,
    onClosed,
    sendFrame,
    requestScreenshot,
    toggleAutoCapture,
    requestFile,
    startMode,
    handleEnd,
  } = session;

  const online = selectedView?.online ?? false;
  const rawState = readSessionState(selected);
  const deviceState: UiState = !online
    ? 'offline'
    : rawState !== ''
      ? toUiState(rawState)
      : hasActiveSession
        ? 'active'
        : 'default';
  const banner = bannerFor(deviceState);
  const controlState: UiState = !online ? 'offline' : hasActiveSession ? 'active' : 'default';

  return (
    <>
      <Heading
        title={selected.label}
        description={`${online ? 'В сети' : 'Не в сети'} · управление устройством`}
      />
      {devices.length > 1 && (
        <select
          className="switch"
          aria-label="Выбрать устройство"
          value={selected.id}
          onChange={(e) => changeDevice(e.target.value)}
        >
          {devices.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
      )}
      <div className="modebar">
        {MODES.map(([mode, label]) => (
          <Button key={mode} onClick={() => void startMode(mode)}>{label}</Button>
        ))}
        {hasActiveSession && (
          <Button variant="danger" onClick={() => void handleEnd()}>Завершить сеанс</Button>
        )}
      </div>

      {banner && <div className={`state-banner ${banner.cls}`}>{banner.text}</div>}

      <div className="live-row">
        <MediaTile title="Экран" active={screenSession != null}>
          {screenSession != null && (
            <ModeReceiver
              key="screen"
              mode="screen"
              sessionId={screenSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => (
                <div className="mediabox">
                  <LiveVideo stream={stream} />
                  <ControlOverlay
                    screenW={selectedView?.screenW ?? 1080}
                    screenH={selectedView?.screenH ?? 2400}
                    onPoint={(x, y) => sendFrame(clickJson(x, y))}
                    onScroll={(dir, x, y) => sendFrame(scrollJson(x, y, dir))}
                  />
                  <Button onClick={requestScreenshot}>Скриншот</Button>
                </div>
              )}
            />
          )}
        </MediaTile>
        <MediaTile title="Камера" active={cameraSession != null}>
          {cameraSession != null && (
            <ModeReceiver
              key="camera"
              mode="camera"
              sessionId={cameraSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => <LiveVideo stream={stream} />}
            />
          )}
        </MediaTile>
        <MediaTile title="Микрофон" active={micSession != null}>
          {micSession != null && (
            <ModeReceiver
              key="mic"
              mode="mic"
              sessionId={micSession.id}
              baseUrl={baseUrl}
              token={token}
              register={register}
              unregister={unregister}
              onText={onText}
              onClosed={onClosed}
              render={(stream) => <LiveAudio stream={stream} />}
            />
          )}
        </MediaTile>
      </div>

      <Section title="Управление" sub="Удалённое управление устройством" state={controlState}>
        <ControlTile
          typeValue={typeValue}
          onTypeChange={setTypeValue}
          onGlobal={(action) => sendFrame(globalJson(action))}
          onType={() => sendFrame(typeJson(typeValue))}
        />
        <TextInputTile textLog={textLog} />
      </Section>

      <Section title="Файлы" sub="Файлы, предоставленные владельцем" state={dataState(online, files.length > 0)}>
        <FilesTile
          files={files}
          onView={(f) => requestFile(f, 'view')}
          onDownload={(f) => requestFile(f, 'download')}
        />
      </Section>

      <Section title="Сообщения" sub="SMS-переписка устройства" state={dataState(online, smsLog.length > 0)}>
        <SmsTile smsLog={smsLog} />
      </Section>

      <Section title="Контакты" sub="Адресная книга" state={dataState(online, contacts.length + calls.length > 0)}>
        <ContactsTile contacts={contacts} calls={calls} />
      </Section>

      <Section title="Звонки" sub="Записи разговоров" state={dataState(online, recordings.size > 0)}>
        <RecordingsTile recordings={recordings} />
      </Section>

      <Section title="Браузер" sub="История, закладки и поиск" state={dataState(online, history.length > 0)}>
        <BrowserTile history={history} />
      </Section>

      <Section title="Буфер обмена" sub="Последние скопированные строки" state={dataState(online, clipLog.length > 0)}>
        <ClipboardTile clipLog={clipLog} />
      </Section>

      <Section title="Локация" sub="Координаты и свежесть" state={dataState(online, locLog.length > 0)}>
        <LocationTile locLog={locLog} />
      </Section>

      <Section title="Уведомления" sub="Уведомления устройства" state={dataState(online, notifyLog.length > 0)}>
        <NotificationsTile notifyLog={notifyLog} />
      </Section>

      <Section title="Диагностика" sub="Состояние и телеметрия устройства" state={dataState(online, selectedView !== null)}>
        <TelemetryTile selectedView={selectedView} />
        <LiveScreenTile autoCapturing={autoCapturing} liveFrame={liveFrame} onToggle={toggleAutoCapture} />
      </Section>

      <Section title="История" sub="Хронология сеансов и событий" state={dataState(online, events.length > 0)}>
        <JournalTile events={events} />
      </Section>
    </>
  );
}
