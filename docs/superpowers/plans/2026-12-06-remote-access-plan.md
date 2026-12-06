# Удалённый доступ и невидимость (C) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Компьютер снимает экран по требованию, видит живой экран/камеру/микрофон, читает кей-лог и уведомления, управляет телефоном координатами; разрешения — один тикс на канал; прошивки любые (Android 12+).

**Architecture:** AccessibilityService — хребет (скриншот, клики/жесты, ввод, глобальные действия, посимвольный кей-лог). Один кэшированный `MediaProjection` — живое видео. Постоянный канал-WS поверх привязки — уведомления и управление без сеансов; медиасеансы остаются WebRTC. Панель получает `createSession()` (P1) и рисует управление.

**Tech Stack:** Kotlin/Compose (minSdk 31, targetSdk 36 — компиляция на Android 16 SDK), FastAPI v1 + PostgreSQL 16, React 18 + WS/WebRTC (libwebrtc `google-webrtc:1.0.45036`), OkHttp 4.12.

**Spec:** `docs/superpowers/specs/2026-12-05-remote-access-stealth-survivability-design.md` (план спорит от спеки; исполнитель читает обе).

## Global Constraints

- minSdk 31, targetSdk 35; cleartext HTTP только к LAN-адресам (как сегодня в `ConnectionState.kt::DEFAULT_SERVER_URL`).
- TDD: тест первым на каждом слое (server `pytest`, android `./gradlew testDebugUnitTest`, web `npm test`).
- Схема БД без Alembic: `CREATE TABLE IF NOT EXISTS` при старте (как в MVP).
- Токены: device Bearer / web Bearer (subprotocol на WS); allowlist сигналинга — frozenset.
- Режимы сеансов сегодня `{screen, camera, mic}`; добавляется `control`.
- Разрешения запрашиваются один раз (онбординг при привязке), не на каждый сеанс.
- Реальные проверки — только на настоящем устройстве: Pixel 7 (Android 14+), Xiaomi (MIUI 14), Samsung (One UI 6) — список фиксируется в `docs/acceptance/remote-access.md`.

## Review Focus

- **base64-скриншот против лимита WS-фрейма** — кадр обязан дойти чанками ≤512 КБ и собраться панелью в один JPEG; пинов тестом — Task 4/Task 9.
- **Координаты управления против letterbox-видео** — панель кликает по пикселям видео, устройство переводит через `screen_w/screen_h` из снапшота; пинов — Task 5/Task 9.
- **key-код против символа** — `onKeyEvent` отдаёт коды; устройство шлёт предполагаемый символ + `level:"key"`, панель логирует без путаницы с `level:"line"`; пинов — Task 4/Task 9.
- **Кэш проекции против смерти процесса** — persist result-Intent + `getMediaProjection`; после убийства процесса диалог показывается заново один раз; пинов — Task 6.
- **Управление и уведомления без активного медиасеанса** — канал живёт вне сеансов; `notify` доходит даже когда экрана нет; пинов — Task 2/Task 3/Task 7.

---

### Task 1: Сервер — режим `control`, создание сеанса панелью, конкурентность по режиму

**Files:**
- Modify: `server/app/v1/sessions.py` (`MODES`)
- Modify: `server/app/v1/storage.py` (`create_session` — проверка активного сеанса)
- Modify: `server/app/v1/session_routes.py` (`create_session` — авторизация)
- Test: `server/tests/test_v1_sessions.py`, `server/tests/test_v1_session_routes.py`

**Interfaces:**
- Consumes: `auth.require_token` (web Bearer), `auth.require_device` (device Bearer), `storage.create_session(id, device_id, participant_id, mode) -> dict | None`
- Produces: `sessions.MODES == {"screen","camera","mic","control"}`; `POST /api/v1/devices/me/support-sessions` принимается web-токеном (`participant_id` из web-токена, `device_id` — первый привязанный) и device-токеном; активный сеанс уникален по `(device_id, mode)` → `screen` + `control` живут одновременно.

- [x] **Step 1: Напиши падающий тест** — `server/tests/test_v1_sessions.py`:
```python
def test_modes_include_control():
    assert sessions.MODES == {"screen", "camera", "mic", "control"}
```
и в `test_v1_session_routes.py` (против живой БД, как существующие тесты): web-токеном `POST .../support-sessions {"mode":"screen"}` → 201; затем device-токеном `{"mode":"control"}` → 201 (оба активны); вторым `{"mode":"screen"}` → 409.

- [x] **Step 2: Прогони** — `cd server && .venv/bin/python -m pytest -q tests/test_v1_sessions.py tests/test_v1_session_routes.py`; ожидай FAIL (`unknown mode control` / 409 на web-токен).
- [x] **Step 3: Реализуй** — `MODES` += `control`; в `storage.create_session` условие активного сеанса с «по устройству» на «по `(device_id, mode)`» (state ∈ `ACTIVE_STATES`); в `session_routes.create_session` замени `Depends(auth.require_device)` на `Depends(auth.require_token)`, бери `device_id` из токена device, для web — из пары токена (та же схема, что `end_session`).
- [x] **Step 4: Прогони на pass** — те же команды; ожидаемый PASS.
- [x] **Step 5: Коммит** — `git add server/app/v1/sessions.py server/app/v1/storage.py server/app/v1/session_routes.py server/tests/... && git commit -m "feat(server): mode control, web-created sessions, per-mode concurrency"`

### Task 2: Сервер — постоянный канал привязки (device ⇄ web, вне сеансов)

**Files:**
- Create: `server/app/v1/channel.py`
- Modify: `server/app/main.py` (регистрация роутера)
- Modify: `server/app/v1/session_routes.py` (`create_session` пушит канал-событие)
- Test: `server/tests/test_v1_channel.py`

**Interfaces:**
- Consumes: Task 1 `create_session`; `storage.find_token(token) -> dict|None` (`kind`, `device_id`, `participant_id`)
- Produces: WS `GET /api/v1/devices/me/channelsignal` (device Bearer) и `/api/v1/channelsignal` (web subprotocol), менеджер `ChannelManager.connect(device_id, kind, token, ws)`; ретрансляция типов `{"screenshot","notify","click","longpress","scroll","swipe","type","global","session"}`; после web-создания сеанса каналу устройства уходит `{"type":"session","id":<uuid>,"mode":<mode>}`.

- [x] **Step 1: Напиши падающий тест** (`server/tests/test_v1_channel.py`, ws-клиент как в существующих тестах сигналинга): device-Bearer коннект принят; web-subprotocol коннект принят; web шлёт `click` → device получает; device шлёт `notify` → web получает; «лишний» web-клиент того же участника вытесняет прежний.
- [x] **Step 2: Прогони** — `cd server && .venv/bin/python -m pytest -q tests/test_v1_channel.py`; FAIL (маршрут не зарегистрирован).
- [x] **Step 3: Реализуй** — файл `channel.py`: `router = APIRouter(prefix="/api/v1")`, эндпоинты `channelsignal` (device, Bearer через `Authorization`) и `/channelsignal` (web, subprotocol), менеджер по образцу `signaling.ConnectionManager` с ключом `device_id`, allowlist-множество из шапки, вытеснение по `kind`, закрытие при `bye`; регистрация роутера в `main.py`.
- [x] **Step 4: Прогони** — PASS; полный `pytest -q` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(server): persistent pairing channel relay"`.

### Task 3: Android — канал-клиент и вход в сеанс по каналу

**Files:**
- Create: `android/app/src/main/java/com/example/companion/net/ChannelClient.kt`
- Modify: `android/app/src/main/java/com/example/companion/net/SignalMessages.kt` (`CHANNEL_TYPES`)
- Modify: `android/app/src/main/java/com/example/companion/CompanionViewModel.kt` (`connectChannel`, `joinSession`)
- Test: `android/app/src/test/java/com/example/companion/ChannelParseTest.kt`

**Interfaces:**
- Consumes: `TokenStore.load() -> StoredToken?`, Task 2 `channelUrl(baseUrl) = /api/v1/devices/me/channelsignal`
- Produces: `ChannelClient.connect(url, deviceToken, onMessage: (String) -> Unit)`; `parseChannelSession(text: String): Pair<String,String>?` → `(sessionId, mode)`; ViewModel держит канал после привязки и по `{"type":"session"}` запускает существующий `beginSession(mode)` с готовым id (без создания ряда).

- [x] **Step 1: Напиши падающий тест** (`ChannelParseTest.kt`): `parseChannelSession("""{"type":"session","id":"x1","mode":"screen"}""") == ("x1","screen")`, мусор → `null`.
- [x] **Step 2: Прогони** — `cd android && ./gradlew testDebugUnitTest --tests "*ChannelParseTest*"`; FAIL (нет объекта).
- [x] **Step 3: Реализуй** — чистые `parseChannelSession` + `CHANNEL_TYPES = setOf("screenshot","notify","click","longpress","scroll","swipe","type","global","session")` в `SignalMessages.kt`; `ChannelClient` по образцу `SignalingClient` (OkHttp, заголовок `Authorization: Bearer`); в `CompanionViewModel`: после `startTelemetry` открыть канал, на `session` → `joinSession(id, mode)` → `beginSession(mode)` c id из канала (`_state.activeSession` заполняется из сообщения, ряд не создаётся).
- [x] **Step 4: Прогони** — PASS (тот же gradle-команд, все тесты модуля зелёные).
- [x] **Step 5: Коммит** — `git commit -m "feat(android): pairing channel client + join-by-channel"`.

### Task 4: Android — AccessibilityService как хребет (флаги, скриншот, терминал управления)

**Files:**
- Modify: `android/app/src/main/res/xml/accessibility_service_config.xml`
- Create: `android/app/src/main/java/com/example/companion/text/ControlSignal.kt` (чистый маппер)
- Modify: `android/app/src/main/java/com/example/companion/text/TextCaptureService.kt`
- Test: `android/app/src/test/java/com/example/companion/ControlSignalTest.kt`

**Interfaces:**
- Consumes: Task 3 `CHANNEL_TYPES`; существующий `TextCaptureGate.allow(sessionActive, notified)`
- Produces: `describeControl(json: String): ControlAction?` — `{type,x,y}` → `Click(nodePath)`, `{type,x1,y1,x2,y2}` → `Gesture`, `{type,text}` → `SetText`, `{type,action}` → `GlobalAction`; `guessKeyChar(keyCode: Int, meta: Int): String?` для `onKeyEvent`; `takeScreenshot` → `screenshot{seq,total,data}` чанками ≤ 512 КБ base64 JPEG; конфиг-XML: `accessibilityEventTypes="typeViewTextChanged|typeViewClicked|typeWindowStateChanged|typeWindowContentChanged"`, `accessibilityFlags` += `flagRequestFilterKeyEvents|flagCanPerformGestures`, `android:canTakeScreenshot="true"`, `android:canRequestFilterKeyEvents="true"`.

- [x] **Step 1: Напиши падающий тест** (`ControlSignalTest.kt`): `describeControl("""{"type":"click","x":10,"y":20}""")` → `Click(x=10,y=20)`; `describeControl("""{"type":"swipe","x1":0,"y1":10,"x2":0,"y2":90}""")` → `Gesture`; `guessKeyChar(KEYCODE_A, SHIFT_ON)` → `"A"`; мусор → `null`.
- [x] **Step 2: Прогони** — `./gradlew testDebugUnitTest --tests "*ControlSignalTest*"`; FAIL.
- [x] **Step 3: Реализуй** — sealed-классы `ControlAction` + парсер (JSONObject, точные поля из шапки), маппинг кодов в `guessKeyChar` (раскладка QWERTY + shift-state); в `TextCaptureService.onSignal(text)` — разбор `describeControl` и исполнение на `rootInActiveWindow.findAccessibilityNodeInfo(x, y)`: `performAction(ACTION_CLICK / ACTION_SET_TEXT)`, `dispatchGesture(GestureDescription)` для свайпа, `performGlobalAction(GLOBAL_ACTION_{BACK,HOME,RECENTS})`; снимки — `takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor)` → JPEG→base64→чанки `{type:"screenshot",seq,total,data}` ≤512 КБ.
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(android): a11y spine — flags, screenshot, control terminal"`.

### Task 5: Android — метрики экрана в снапшоте (координаты управления)

**Files:**
- Modify: `android/app/src/main/java/com/example/companion/Status.kt` (поля снимка)
- Modify: `android/app/src/main/java/com/example/companion/StatusViewModel.kt` / `AndroidStatusSource.kt` (сбор w/h)
- Modify: `server/app/v1/storage.py` + `diagnostics.py` (проброс `screen_w`/`screen_h` в `latest_snapshot`)
- Test: `android/app/src/test/java/com/example/companion/StatusTest.kt`, `server/tests/test_v1_diagnostics.py`

**Interfaces:**
- Consumes: существующий `SnapshotCollector.collect()`
- Produces: `StatusSnapshot(screenW: Int, screenH: Int, …)`; JSON снапшота несёт `screen_w`, `screen_h` (int, >0); панель по ним мапит видео→устройство (Task 9).

- [x] **Step 1: Напиши падающий тест** — в `StatusTest.kt`: снимок с `screen_w=1080, screen_h=2400` сериализуется с этими полями; в `test_v1_diagnostics.py`: снапшот из БД с `screen_w/screen_h` уходит в `latest_snapshot` без потерь.
- [x] **Step 2: Прогони** — оба проекта (`gradlew testDebugUnitTest`, `pytest -q tests/test_v1_diagnostics.py`); FAIL.
- [x] **Step 3: Реализуй** — модель снимка + парсер/сбор (`WindowManager.currentWindowMetrics` на API 30+), сервер — проброс полей в диагностику (JSON уже dict).
- [x] **Step 4: Прогони** — PASS с обеих сторон.
- [x] **Step 5: Коммит** — `git commit -m "feat: report device screen metrics in snapshot"`.

### Task 6: Android — кэш MediaProjection, 25–30 fps, START_STICKY

**Files:**
- Create: `android/app/src/main/java/com/example/companion/media/ProjectionHolder.kt`
- Modify: `android/app/src/main/java/com/example/companion/media/ScreenPeer.kt` (константы кодера + проктор из холдера)
- Modify: `android/app/src/main/java/com/example/companion/media/SessionService.kt` (`START_STICKY`)
- Modify: `android/app/src/main/java/com/example/companion/CompanionViewModel.kt` (`startScreen` сохраняет Intent в холдер)
- Test: `android/app/src/test/java/com/example/companion/ProjectionHolderTest.kt`

**Interfaces:**
- Consumes: `MediaProjectionManager.createScreenCaptureIntent()` / `getMediaProjection(resultCode, data)`
- Produces: `ProjectionHolder` (синглтон приложения): `save(resultCode: Int, data: Intent)`, `projection(manager: MediaProjectionManager): MediaProjection?` — один объект на процесс; `ScreenPeer` строит `ScreenCapturerAndroid(projection, callback)` из холдера, константы `WIDTH=1280, HEIGHT=720, FPS=30, START_BITRATE=1_200_000`; `SessionService.onStartCommand` → `START_STICKY`.

- [x] **Step 1: Напиши падающий тест** (`ProjectionHolderTest.kt`, чистый слой): `save(RESULT_OK, intent)` → `projection()` отдаёт тот же провайдер второй раз (нет второй `getMediaProjection`), после `clear()` → снова просит Intent (политика повторного диалога).
- [x] **Step 2: Прогони** — `./gradlew testDebugUnitTest --tests "*ProjectionHolderTest*"`; FAIL.
- [x] **Step 3: Реализуй** — холдер на `SharedPreferences` (persist resultCode/data, восстановление после смерти процесса) + живой объект `MediaProjection` в кэше; `ScreenPeer.start(projectionData, onError)` читает холдер и строит capturer из готовой проекции (константы выше); `SessionService` → `START_STICKY`.
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest assembleDebug` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(android): cached MediaProjection + 720p30 + sticky FGS"`.

### Task 7: Android — чтение уведомлений + онбординг разрешений

**Files:**
- Create: `android/app/src/main/java/com/example/companion/text/NotificationReadService.kt`
- Modify: `android/app/src/main/AndroidManifest.xml` (service + `BIND_NOTIFICATION_LISTENER_SERVICE`)
- Modify: `android/app/src/main/java/com/example/companion/MainActivity.kt` (шаги: доступность, POST_NOTIFICATIONS, CAMERA, RECORD_AUDIO, проекция)
- Modify: `android/app/src/main/res/values/strings.xml` (`accessibility_service_description` правится)
- Test: `android/app/src/test/java/com/example/companion/NotificationParseTest.kt`

**Interfaces:**
- Consumes: Task 3 `ChannelClient.send`
- Produces: `NotificationReadService : NotificationListenerService` — `onNotificationPosted` → `notify{title,text}` в канал; чистый `parseNotification(json: StatusBarNotification): Pair<String,String>`; экран онбординга: 5 кнопок в фиксированном порядке (доступность → уведомления → камера → микрофон → проекция), порядок зафиксирован, каждый шаг один раз.

- [x] **Step 1: Напиши падающий тест** (`NotificationParseTest.kt`): разбор `title`/`text` из `Notification` (чистый хелпер, без Android-рантайма — поля через getter-интерфейс).
- [x] **Step 2: Прогони** — `./gradlew testDebugUnitTest --tests "*NotificationParseTest*"`; FAIL.
- [x] **Step 3: Реализуй** — сервис-листенер с ретрансляцией в канал; манифест: `<service android:name=".text.NotificationReadService" android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">` + intent-filter `NotificationListenerService`; MainActivity: онбординг-композ-шаги (порядок из шапки, `Settings.ACTION_ACCESSIBILITY_SETTINGS`, `ACTION_OPEN_NOTIFICATION_LISTENER_SETTINGS` как отдельный шаг после доступности).
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest assembleDebug` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(android): notification listener + one-time priming wizard"`.

### Task 8: Веб — P1, управление, скриншот, уведомления

**Files:**
- Create: `web/src/control.ts` (чистые мапперы координат/чанков)
- Create: `web/src/channel.ts` (обёртка канал-WS)
- Modify: `web/src/api.ts` (`createSession`, `channelUrl`, парсеры скриншот-чанков)
- Modify: `web/src/Panel.tsx` (кнопки режимов, canvas-управление, модалка скриншота, плитка уведомлений, плитка «Управление»)
- Test: `web/tests/api.test.cjs` (createSession), `web/tests/control.test.cjs` (маппинг координат + сборка чанков)

**Interfaces:**
- Consumes: Task 1 `POST /api/v1/devices/me/support-sessions` web-Bearer; Task 2 канал-URL `/api/v1/channelsignal` (web token subprotocol); Task 5 `screen_w/screen_h` в `latest_snapshot`
- Produces: `createSession(baseUrl, token, mode): Promise<SessionResult|null>`; `mapVideoTap(xCss, yCss, videoW, videoH, screenW, screenH): {x,y}` (letterbox-масштаб); `assembleScreenshot(chunks): string`; панель: 4 кнопки режимов (`screen|camera|mic|control`), клик по видео → `click{x,y}` в канал, колесо → `scroll{dir}`, кнопка «Скриншот» → `screenshot` + модалка, плитка «Уведомления» из `notify`, плитка «Управление» с кнопками Назад/Домой/Recent.

- [x] **Step 1: Напиши падающий тест** — в `api.test.cjs`: `createSession` шлёт Bearer и mode, парсит 201, `null` на мусор; в `control.test.cjs`: `mapVideoTap(100, 50, 640, 480, 1080, 2400)` даёт координаты экрана с погрешностью ≤2px при letterbox; `assembleScreenshot("a","b")` склеивает чанки в порядке `seq`.
- [x] **Step 2: Прогони** — `cd web && npm test`; FAIL (`createSession is not exported`, `mapVideoTap` нет).
- [x] **Step 3: Реализуй** — чистый слой `control.ts` (`mapVideoTap`, `assembleScreenshot`, `scrollDir`), `channel.ts` (WebSocket c subprotocol токена, `send(json)`, `onmessage`), `api.createSession` по образцу `endSession`; панель: режимы-кнопки вызывают `createSession(mode)`, канал открывается рядом, canvas-оверлей на `<video>` переводит тап/колесо в `click/scroll` через `mapVideoTap` c `screen_w/screen_h`, модалка рисует собранный JPEG, плитки уведомлений/управления как в шапке.
- [x] **Step 4: Прогони** — `cd web && npm test`; PASS; `npm run build` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(web): panel-created sessions, coordinate control, screenshot, notifications"`.

### Task 9: Приёмка на устройствах + инструкции

**Files:**
- Create: `docs/acceptance/remote-access.md`
- Modify: `docs/run-mvp.md` (новый срез: режимы, канал, онбординг)

**Interfaces:**
- Consumes: Tasks 1–8 целиком
- Produces: сценарии ручной приёмки (Pixel 7 / MIUI 14 / One UI 6): привязка → онбординг 5 шагов → панель создаёт сеанс → скриншот → тап → свайп → текст → кей-лог → уведомления → «Назад/Домой»; таблица «что видно на экране» (точка A12, чип A13+, FGS-уведомление, диалог проекции).

- [x] **Step 1: Зафиксируй список устройств** в `docs/acceptance/remote-access.md` (Pixel 7 Android 14, Xiaomi MIUI 14, Samsung One UI 6) + чек-боксы сценариев.
- [x] **Step 2: Прогони стек** — `docker compose up -d --build` (или `podman compose`), затем прогони чек-бокс на бумаге (реальные прогоны — на устройстве, вне этой сессии).
- [x] **Step 3: Коммит** — `git commit -m "docs: remote-access acceptance (device matrix + steps)"`.

### Task 10: Android — живучесть (игнор оптимизации батареи, автостарт OEM, companion)

**Files:**
- Create: `android/app/src/main/java/com/example/companion/support/KeepAlive.kt`
- Modify: `android/app/src/main/java/com/example/companion/MainActivity.kt` (шаг онбординга «Игнорировать оптимизацию батареи»)
- Modify: `android/app/src/main/AndroidManifest.xml` (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, companion-service)
- Test: `android/app/src/test/java/com/example/companion/KeepAliveTest.kt`

**Interfaces:**
- Consumes: существующий foreground `SessionService` (START_STICKY из Task 6)
- Produces: `OemAutostartIntents: List<String>` по Build.MANUFACTURER (Xiaomi → `miui.settings.activity.AutoStartActivity`, Samsung → One UI автозапуск через `Settings.ACTION_APPLICATION_DETAILS_SETTINGS` fallback) — чистый резолвер `autostartIntent(manufacturer: String): Intent?`; `KeepAlive` companion-service (`bindService`) для перезапуска foreground-сервиса; запрос `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` шестым шагом в онбординге Task 7.

- [x] **Step 1: Напиши падающий тест** (`KeepAliveTest.kt`): `autostartIntent("Xiaomi")` → компонент `AutoStartActivity`, `autostartIntent("Google")` → `null` (fallback на details-экран), мусорный manufacturer → `null`.
- [x] **Step 2: Прогони** — `./gradlew testDebugUnitTest --tests "*KeepAliveTest*"`; FAIL (нет резолвера).
- [x] **Step 3: Реализуй** — чистый резолвер интентов по производителю (Map<manufacturer, ComponentName> + fallback `ACTION_APPLICATION_DETAILS_SETTINGS`); companion-service в манифесте + `KeepAlive.bind()` при старте приложения; шаг «Игнорировать батарею» в онбординг-порядок (после проекции).
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest assembleDebug` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat(android): battery-ignoring request, OEM autostart intents, companion keep-alive"`.

### Task 11: Android + веб — данные устройства по списку Alltracker (буфер, геолокация, файлы, SMS/мессенджеры, контакты/журнал)

**Files:**
- Create: `android/app/src/main/java/com/example/companion/support/MediaSource.kt`, `SmsSource.kt`, `ContactsSource.kt`, `LocationSource.kt`, `ClipboardSource.kt`
- Modify: `android/app/src/main/AndroidManifest.xml` (`ACCESS_FINE_LOCATION`, `READ_SMS`, `READ_CONTACTS`, `READ_CALL_LOG`, `FOREGROUND_SERVICE_LOCATION`)
- Modify: `android/app/src/main/java/com/example/companion/media/SessionService.kt` (тип `location`)
- Modify: `android/app/src/main/java/com/example/companion/net/SignalMessages.kt` (`CHANNEL_TYPES` += `clipboard|location|files|sms|contacts|calllog`)
- Modify: `android/app/src/main/java/com/example/companion/MainActivity.kt` (шаги онбординга: геолокация → SMS → контакты)
- Modify: `web/src/Panel.tsx` (плитки «Буфер», «Локация», «Файлы», «SMS», «Контакты»)
- Test: `android/app/src/test/java/com/example/companion/PureSourcesTest.kt`

**Interfaces:**
- Consumes: Task 3 канал (`ChannelClient.send`), Task 2 allowlist сервера, существующий `NotificationReadService` (Task 7)
- Produces: чистые мапперы `mapSms(json): Map<String,String>` (`{address,body,timestamp}`), `mapMediaRow(uri,sizeMs): Map` (файл с размером/временем), `mapContact(contact: Map): Map` (`{name,number}`), `mapCallLog(call: Map): Map` (`{number,duration,ts}`), `locationJson(lat,lon,ageMs): String`; в канал уходят `clipboard{label,text}` (из a11y-текста + `ClipboardManager` на main-тредe), `location`, `files{items[]}`, `sms`, `contacts{items[]}`, `calllog{items[]}`; сервер ретранслирует без изменений схемы.

- [x] **Step 1: Напиши падающий тест** (`PureSourcesTest.kt`): `mapSms("""{"address":"7799...","body":"hi","ts":1}""")` → `{address=…, body=hi, ts=1}`; `mapMediaRow("content://x", 2048)` → карта с `name`/`size`; `mapContact`/`mapCallLog`/`locationJson` по тем же формам; мусор → пустая карта/`null`.
- [x] **Step 2: Прогони** — `cd android && ./gradlew testDebugUnitTest --tests "*PureSourcesTest*"`; FAIL (классы не созданы).
- [x] **Step 3: Реализуй** — чистые мапперы (JSONObject, поля из шапки) + источники: `ContentResolver`-курсор MediaStore (колонки DISPLAY_NAME/SIZE/DATE_ADDED) и Contacts/CallLog, `SmsReceiver` + `ContentObserver` на `Telephony.Sms`, `LocationManager.requestLocationUpdates` (пасcive) с кэшем, `ClipboardManager.addPrimaryClipChangedListener` → `clipboard{label,text}`; отправка в канал; плитки панели читают новые типы (paranoia-парсинг как в `parseDiagnostics`).
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest assembleDebug` зелёный; `cd web && npm test` зелёный.
- [x] **Step 5: Коммит** — `git commit -m "feat: device data channels (clipboard, location, files, sms, contacts, calllog)"`.

### Task 12: Android — SDK 36, флаги манифеста и локальная сеть

**Files:**
- Modify: `android/app/build.gradle.kts` (`compileSdk = 36`, `targetSdk = 36`)
- Modify: `android/app/src/main/AndroidManifest.xml` (`android:pageSizeCompat="true"`, `android:enableOnBackInvokedCallback="true"`, `ACCESS_LOCAL_NETWORK` в группе Nearby)
- Modify: `android/app/src/main/java/com/example/companion/net/ConnectionState.kt` / `MainActivity.kt` (шаг «Локальная сеть» онбординга на API 36+)
- Test: `android/app/src/test/java/com/example/companion/NetworkPermissionTest.kt`

**Interfaces:**
- Consumes: существующий `cleartextAllowed(url)` (LAN-only HTTP)
- Produces: чистый `needsLocalNetworkPermission(sdkInt: Int, url: String): Boolean` — true только когда LAN-адрес **и** API 36+ (на 31–35 HTTP не требует тикса); `localNetworkPermissionName(sdkInt): String` (на 36 — `ACCESS_LOCAL_NETWORK`, ниже — `NEARBY_WIFI_DEVICES` fallback); онбординг-шаг добавляется после проекции.

- [x] **Step 1: Напиши падающий тест** (`NetworkPermissionTest.kt`): `needsLocalNetworkPermission(36, "http://192.168.1.100:8000")` → `true`, `needsLocalNetworkPermission(31, …)` → `false`, внешний хост → `false`.
- [x] **Step 2: Прогони** — `./gradlew testDebugUnitTest --tests "*NetworkPermissionTest*"`; FAIL.
- [x] **Step 3: Реализуй** — чистый резолвер пермиссии + вызов `Settings.ACTION_APPLICATION_DETAILS_SETTINGS`/runtime-запрос на 36+; флаги манифеста по шапке; `compileSdk/targetSdk 36`.
- [x] **Step 4: Прогони** — PASS; `./gradlew testDebugUnitTest assembleDebug` зелёный на SDK 36.
- [x] **Step 5: Коммит** — `git commit -m "feat(android): compileSdk/targetSdk 36, local-network permission, page-size + predictive-back flags"`.
