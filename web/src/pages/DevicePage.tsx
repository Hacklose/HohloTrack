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

  return (
    <>
      <Heading
        title={selected.label}
        description={`${selectedView?.online ? 'В сети' : 'Не в сети'} · управление устройством`}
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

      <div className="tiles">
        <TextInputTile textLog={textLog} />
        <NotificationsTile notifyLog={notifyLog} />
        <ClipboardTile clipLog={clipLog} />
        <LocationTile locLog={locLog} />
        <LiveScreenTile autoCapturing={autoCapturing} liveFrame={liveFrame} onToggle={toggleAutoCapture} />
        <FilesTile
          files={files}
          onView={(f) => requestFile(f, 'view')}
          onDownload={(f) => requestFile(f, 'download')}
        />
        <SmsTile smsLog={smsLog} />
        <ContactsTile contacts={contacts} calls={calls} />
        <RecordingsTile recordings={recordings} />
        <BrowserTile history={history} />
        <ControlTile
          typeValue={typeValue}
          onTypeChange={setTypeValue}
          onGlobal={(action) => sendFrame(globalJson(action))}
          onType={() => sendFrame(typeJson(typeValue))}
        />
        <TelemetryTile selectedView={selectedView} />
        <JournalTile events={events} />
      </div>
    </>
  );
}
