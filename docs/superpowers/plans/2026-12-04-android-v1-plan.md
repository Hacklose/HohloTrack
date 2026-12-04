# Android v1 (клиент) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended)
> or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax.

**Goal:** Превратить существующее Android-приложение в тонкого клиента: привязка по коду, реальная
телеметрия на сервер, WebSocket-сигнализация, захват экрана/камеры/микрофона (WebRTC) и перехват текста
(AccessibilityService) — всё управление/отображение остаётся в веб-панели.

**Architecture:** Приложение «пустое»: минимум UI (ввод кода привязки, статус, согласие), вся логика —
передача данных на сервер `/api/v1/*`. Переиспользуем существующие `AndroidStatusSource`/`SnapshotCollector`/
`Status`/`ProjectionRun`. Чистая Kotlin-логика тестируется без Android SDK (паттерн `StatusChecks` + JUnit-обёртка
+ `tools/*.sh`), интеграция с Android API проверяется сборкой `assembleDebug` + ручной проверкой на устройстве.

**Tech Stack:** Kotlin 2.0.21, Compose BOM 2024.12.01, OkHttp (HTTP+WebSocket), org.webrtc:google-webrtc,
Camera2/AudioRecord/MediaProjection (SDK), org.json (SDK), SharedPreferences.

**Spec:** `docs/superpowers/specs/2026-12-04-mvp-design.md` (разделы «Android», «Протокол»), решение заказчика
от 2026-12-04: сначала весь Android, веб-панель потом; приложение-пустышка (только передача).

## Global Constraints

- minSdk 31, targetSdk 35, AGP 8.7.3, Kotlin 2.0.21, Compose BOM 2024.12.01, байткод Java 17 (JDK 21 в среде).
- Существующий код Stage 01–03 сохраняем и переиспользуем (`Status`, `AndroidStatusSource`, `SnapshotCollector`,
  `StatusViewModel`, `ProjectionRun`, `MainActivity`). Новое — в пакетах `net/`, `media/`, `text/`, `pairing/`.
- Сетевые значения совпадают с сервером: `wifi|cellular|ethernet|none|other|unknown` (уже `Transport.wire`).
- `battery_percent` целое `0..100`; `charging` — `bool | null`. `collected_at` — ISO-8601 UTC.
- Токен хранится только в `SharedPreferences` (без Room/DataStore). Никакого хранения медиа/текста на устройстве.
- Cleartext HTTP только к LAN: `network-security-config` (иначе `usesCleartextTraffic=false` блокирует).
- Манифест: `INTERNET`, `FOREGROUND_SERVICE_MEDIA_PROJECTION|_CAMERA|_MICROPHONE`, `RECORD_AUDIO`, `CAMERA`,
  `BIND_ACCESSIBILITY_SERVICE`.
- Захват экрана/камеры/микрофона — только после системного согласия; отказ в диалоге → потока нет (`ProjectionRun.DENIED`).
- WebSocket-сообщения: allowlist `offer|answer|ice|bye|text` (совпадает с сервером).

## Review Focus

1. `battery_percent` вне `0..100` или сеть не из списка → сериализовать в валидное значение (сервер вернёт 422).
2. Код привязки не 6 цифр → отклонить на клиенте до POST (не спамить сервер).
3. WebSocket-сообщение вне allowlist → не отправлять (отбросить), не слать мусор.
4. Cleartext к LAN заблокирован по умолчанию → без `network-security-config` HTTP не дойдёт.
5. Токен отсутствует/пуст → пропустить отправку телеметрии, а не слать 401.
6. Медиа без согласия (отказ в системном диалоге) → поток не передаётся.

---

### Task 1: Сеть + привязка по коду

**Files:**
- Modify: `android/app/build.gradle.kts` (добавить `com.squareup.okhttp3:okhttp:4.12.0`)
- Modify: `android/app/src/main/AndroidManifest.xml` (`INTERNET`, `networkSecurityConfig`)
- Create: `android/app/src/main/res/xml/network_security_config.xml`
- Create: `android/app/src/main/java/com/example/companion/pairing/Code.kt`
- Create: `android/app/src/main/java/com/example/companion/net/TokenStore.kt`
- Create: `android/app/src/main/java/com/example/companion/net/ApiClient.kt`
- Test: `android/app/src/test/java/com/example/companion/PairingTest.kt`

**Interfaces:**
- Produces: `pairing.isValidCode(code: String): Boolean` (ровно 6 цифр);
  `net.parseClaim(json: String): Claim?` где `data class Claim(val deviceId: String, val deviceToken: String)`;
  `TokenStore.save(deviceId: String, deviceToken: String)` / `TokenStore.load(): StoredToken?` (SharedPreferences);
  `ApiClient.claim(baseUrl: String, code: String): Claim?` (POST `/api/v1/pair/claim`, тело `{"code": code}`,
  при 200 парсит `device_id`/`device_token`, иначе `null`).

- [ ] **Step 1: Write the failing test** — `isValidCode`: `"123456"`→true, `"12345"`/`"1234567"`/`"abcdef"`/`""`→false;
  `parseClaim`: валидный JSON `{"device_id":"d1","device_token":"t1"}` → `Claim("d1","t1")`, без `device_token` → `null`.

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `pairing.Code`/`net.parseClaim`).

- [ ] **Step 3: Implement** `Code.kt` (isValidCode) + `ApiClient.kt` (parseClaim + OkHttp claim);
  `TokenStore.kt`; network-security-config (cleartext `127.0.0.1` и локальные RFC1918) + манифест.

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): pairing and network base"`.

### Task 2: Телеметрия на сервер

**Files:**
- Create: `android/app/src/main/java/com/example/companion/net/SnapshotJson.kt`
- Create: `android/app/src/main/java/com/example/companion/net/SnapshotSender.kt`
- Test: `android/app/src/test/java/com/example/companion/SnapshotJsonTest.kt`

**Interfaces:**
- Consumes: `Status.DeviceSnapshot`, `Transport`, `TokenStore`, `ApiClient`.
- Produces: `net.snapshotBody(batteryPercent: Int?, charging: Boolean?, network: Transport, collectedAt: String): String`
  (JSON `{"battery_percent":..,"charging":..,"network":"<wire>","collected_at":".."}`; `charging` null → `null`);
  `SnapshotSender.post(client, baseUrl, token, snapshot)` (POST `/api/v1/devices/me/snapshot`, заголовок
  `Authorization: Bearer <token>`); периодический цикл (coroutine, интервал 30 с) + по кнопке.

- [ ] **Step 1: Write the failing test** — `snapshotBody(78, true, WIFI, "2026-01-01T00:00:00Z")` содержит все 4 поля
  с точными значениями; `charging=null` → `"charging":null`; `network` сериализуется как `"wifi"`.

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `net.snapshotBody`).

- [ ] **Step 3: Implement** `SnapshotJson.kt` (snapshotBody, org.json) + `SnapshotSender.kt` (OkHttp POST + цикл).

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): telemetry sender"`.

### Task 3: WebSocket-сигнализация

**Files:**
- Create: `android/app/src/main/java/com/example/companion/net/SignalMessages.kt`
- Create: `android/app/src/main/java/com/example/companion/net/SignalingClient.kt`
- Test: `android/app/src/test/java/com/example/companion/SignalMessagesTest.kt`

**Interfaces:**
- Produces: `net.ALLOWED_SIGNAL_TYPES = setOf("offer","answer","ice","bye","text")`;
  `net.buildSignalUrl(baseUrl: String, sessionId: String, token: String): String` →
  `<baseUrl>/api/v1/support-sessions/<sessionId>/signal?token=<token>` (baseUrl с ведущим `http://`, без хвостового `/`);
  `SignalingClient` (OkHttp WebSocket: connect, send(json) только если `type` ∈ allowlist, onMessage, onClose).

- [ ] **Step 1: Write the failing test** — `ALLOWED_SIGNAL_TYPES` совпадает с серверным allowlist;
  `buildSignalUrl("http://192.168.1.5:8000","s1","tok")` == `"http://192.168.1.5:8000/api/v1/support-sessions/s1/signal?token=tok"`;
  `isAllowedSignalType("offer")`→true, `isAllowedSignalType("chat")`→false.

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `net.SignalMessages`).

- [ ] **Step 3: Implement** `SignalMessages.kt` + `SignalingClient.kt` (OkHttp `Request` upgrade, listener).

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): websocket signaling client"`.

### Task 4: WebRTC — захват экрана

**Files:**
- Modify: `android/app/build.gradle.kts` (добавить `org.webrtc:google-webrtc:1.0.32006`)
- Create: `android/app/src/main/java/com/example/companion/media/ScreenPeer.kt`
- Test: `android/app/src/test/java/com/example/companion/ProjectionRunTest.kt`

**Interfaces:**
- Consumes: `support.ProjectionRun` (существующая машина состояний), `net.SignalingClient`.
- Produces: `ScreenPeer` — `start(mediaProjection)`: `MediaProjection` → `ScreenCapturerAndroid` → `VideoTrack` →
  `PeerConnection` (offer генерируется, SDP/ICE уходят через `SignalingClient`); `stop(reason)`.
  Отказ системного диалога (`DENIED`) → не стартует, `endReason=DENIED`.

- [ ] **Step 1: Write the failing test** — `ProjectionRun` (JUnit): `request()` в IDLE → `AWAITING`; `approve(верный id)`
  → `STARTING`; `started(id)` → `ACTIVE`; `stop(id, DENIED)` → IDLE и `endReason=DENIED`; повторный `request()` в
  не-IDLE → `null`.

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `ProjectionRunTest`, поведение не покрыто).

- [ ] **Step 3: Implement** `ProjectionRunTest` (если состояние не покрыто — сначала чинить `ProjectionRun`), затем
  `ScreenPeer.kt` (libwebrtc: PeerConnectionFactory, VideoCapturer, SDP offer/answer, ICE relay).

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): webrtc screen sender"`.

### Task 5: Камера + микрофон

**Files:**
- Create: `android/app/src/main/java/com/example/companion/media/CameraPeer.kt`
- Create: `android/app/src/main/java/com/example/companion/media/AudioPeer.kt`
- Modify: `android/app/src/main/AndroidManifest.xml` (`CAMERA`, `RECORD_AUDIO`, foreground-service types)

**Interfaces:**
- Consumes: `net.SignalingClient`.
- Produces: `CameraPeer` (Camera2 → `VideoTrack`, превью, освобождение ресурсов при `stop`);
  `AudioPeer` (AudioRecord → `AudioTrack`, включается только по отдельной явной кнопке, `stop` освобождает буфер).

- [ ] **Step 1: Write the failing test** — режимная логика: `media.Modes.isAudioEnabled` отдаёт `false`, пока явно не
  включено (чистая функция переключателя аудио).

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `media.Modes`).

- [ ] **Step 3: Implement** `CameraPeer.kt`, `AudioPeer.kt`, `Modes` (переключатель аудио), манифест-права.

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): camera and mic peers"`.

### Task 6: Перехват текста (AccessibilityService)

**Files:**
- Create: `android/app/src/main/java/com/example/companion/text/TextCaptureService.kt`
- Create: `android/app/src/main/res/xml/accessibility_service_config.xml`
- Modify: `android/app/src/main/AndroidManifest.xml` (`<service>` + `BIND_ACCESSIBILITY_SERVICE`)
- Test: `android/app/src/test/java/com/example/companion/TextCaptureGateTest.kt`

**Interfaces:**
- Produces: `text.TextCaptureGate` (чистая логика: `allow(sessionActive: Boolean, notified: Boolean): Boolean` —
  захват только в активном сеансе И при живом уведомлении); `TextCaptureService` — `AccessibilityService`,
  `onAccessibilityEvent` при `TYPE_VIEW_TEXT_CHANGED` шлёт текст через `SignalingClient` типом `text`, только если
  `gate.allow(...)`; foreground-уведомление «Идёт перехват текста».

- [ ] **Step 1: Write the failing test** — `TextCaptureGate.allow`: `allow(true,true)`→true; `allow(false,true)`→false;
  `allow(true,false)`→false; `allow(false,false)`→false.

- [ ] **Step 2: Run to verify fails** — `./gradlew testDebugUnitTest` → FAIL (нет `text.TextCaptureGate`).

- [ ] **Step 3: Implement** `TextCaptureGate` + `TextCaptureService` + конфиг + манифест.

- [ ] **Step 4: Run to verify passes** — `./gradlew testDebugUnitTest` → PASS; `assembleDebug` → BUILD SUCCESSFUL.

- [ ] **Step 5: Commit** — `git add android/ && git commit -m "feat(android): text capture accessibility service"`.
