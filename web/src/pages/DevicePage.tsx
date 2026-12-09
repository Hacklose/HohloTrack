import type { DeviceDiagnostic } from '../api';
import { clickJson, globalJson, scrollJson, typeJson } from '../control';
import { journalEntries, type DeviceView } from '../telemetry';
import { recordWavDataUrl } from '../record';
import { formatBytes, kindLabel } from '../utils';
import { MODES } from '../config';
import type { ActiveSession } from '../types';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Heading } from '../components/Heading';
import { MediaTile } from '../components/media/MediaTile';
import { LiveVideo } from '../components/media/LiveVideo';
import { LiveAudio } from '../components/media/LiveAudio';
import { ControlOverlay } from '../components/media/ControlOverlay';
import { ModeReceiver } from '../components/media/ModeReceiver';
import type { DeviceSession } from '../hooks/useDeviceSession';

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
        <Card className="tile">
          <h3>Тестовый ввод</h3>
          {textLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {textLog.map((e) => (
                <li key={e.id}>{e.text}</li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Уведомления</h3>
          {notifyLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {notifyLog.map((n) => (
                <li key={n.id}>
                  {n.time} {n.title}
                  {n.body !== n.title ? ` — ${n.body}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Буфер</h3>
          {clipLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {clipLog.map((c) => (
                <li key={c.id}>
                  {c.label} {c.text}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Локация</h3>
          {locLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {locLog.map((l) => (
                <li key={l.id}>
                  {l.lat.toFixed(5)}, {l.lon.toFixed(5)} · {Math.round(l.age / 1000)} с
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Live экран</h3>
          <div className="tile-btnrow">
            <Button onClick={toggleAutoCapture}>{autoCapturing ? 'Остановить' : 'Запустить'}</Button>
          </div>
          {autoCapturing && liveFrame === null ? (
            <p className="placeholder">ожидание кадра…</p>
          ) : liveFrame !== null ? (
            <img src={liveFrame} alt="Live экран" />
          ) : (
            <p className="placeholder">автозахват выключен</p>
          )}
        </Card>
        <Card className="tile">
          <h3>Файлы</h3>
          {files.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul className="file-list">
              {files.map((f, i) => (
                <li key={`f-${i}`} className="file-item">
                  <span className="file-name" title={f.uri}>{f.name || f.uri || '(без имени)'}</span>
                  <span className="file-size">{formatBytes(f.size)}</span>
                  {f.mime.startsWith('image/') && (
                    <Button onClick={() => requestFile(f, 'view')}>Показать</Button>
                  )}
                  <Button onClick={() => requestFile(f, 'download')}>Скачать</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>SMS</h3>
          {smsLog.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {smsLog.map((s) => (
                <li key={s.id}>
                  {s.time} {s.address} — {s.body}
                </li>
              ))}
            </ul>
          )}
        </Card>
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
        <Card className="tile">
          <h3>Записи звонков</h3>
          {recordings.size === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {[...recordings.entries()].map(([number, rec]) => (
                <li key={number}>
                  <audio controls src={recordWavDataUrl(rec.chunks, 8000)} />
                  {number} · {rec.seconds} c
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Браузер</h3>
          {history.length === 0 ? (
            <p className="placeholder">нет данных</p>
          ) : (
            <ul>
              {history.map((h, i) => (
                <li key={`h-${i}`}>
                  <span className="badge">{kindLabel(h.kind)}</span>{' '}
                  {h.browser ? `${h.browser} · ` : ''}
                  {h.title || h.url}
                  {h.title && h.url ? ` — ${h.url}` : ''}
                  {h.ts > 0 ? ` · ${new Date(h.ts).toLocaleString()}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="tile">
          <h3>Управление</h3>
          <div className="tile-btnrow">
            <Button onClick={() => sendFrame(globalJson('back'))}>Назад</Button>
            <Button onClick={() => sendFrame(globalJson('home'))}>Домой</Button>
            <Button onClick={() => sendFrame(globalJson('recents'))}>Recent</Button>
          </div>
          <div className="tile-inputrow">
            <input
              className="input"
              value={typeValue}
              onChange={(e) => setTypeValue(e.target.value)}
              placeholder="Текст для ввода"
            />
            <Button onClick={() => sendFrame(typeJson(typeValue))}>Ввести</Button>
          </div>
        </Card>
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
      </div>
    </>
  );
}
