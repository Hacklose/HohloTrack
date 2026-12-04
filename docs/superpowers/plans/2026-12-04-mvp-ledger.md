# SDD ledger — план: docs/superpowers/plans/2026-12-04-mvp-plan.md

База: коммит `bb029c6` (исходный код Stage 01–03 + частичный Stage 27).

## Прогресс

- **Foundation** — готово: git init, baseline `bb029c6`, дизайн-док и план записаны.
- **Task 1 (Phase 0, окружение)** — ГОТОВО (`59f8ea9`): JDK 21, Android SDK (platform 35,
  build-tools 35.0.0, platform-tools), Gradle 8.9 wrapper, `testDebugUnitTest` 8 passed, APK
  `app-debug.apk` (21.2M). Ruling: JDK 21 вместо отсутствующего 17 (совместимо с AGP 8.7.3/Gradle 8.9).
  Исправлен предсуществующий баг `pad` в `LocalProjectionActivity.kt` (код раньше не компилировался).
- **Task 2 (Phase 1, сервер)** — ГОТОВО. v1 API полностью реализован поверх привязки:
  привязка (`POST /api/v1/pair`, `/pair/claim`), auth (Bearer-токены, `find_token`/`touch_device`),
  телеметрия (`POST/GET /devices/me/snapshot`, `GET /devices/me`), сеансы (машина состояний + маршруты),
  сигнализация (WebSocket-ретранслятор с allowlist) и диагностика (`GET /api/v1/diagnostics`).
  Коммиты: `e0c14ea` (auth), `b8cf019` (telemetry), `52b9651` (state machine), `7c489d1` (session routes),
  `e148e78` (signaling+diagnostics). Полный прогон `65 passed`.
  Ruling: `GET /devices/me/snapshot/latest` — только device-токен (device_id берётся из токена);
  веб читает снимок конкретного устройства через `GET /devices/me` + `latest_telemetry` внутри
  `GET /diagnostics`. Ruling: невалидный переход состояния → 409 Conflict; `end` идемпотентен (200).

- **Task 3–8 (Phases 2–7)** — план записан: `docs/superpowers/plans/2026-12-04-android-v1-plan.md`
  (6 задач Android) + `docs/superpowers/plans/2026-12-04-mvp-remaining.md` (карта остатка).

- **Android план (6 задач) — ВСЕ ГОТОВО** (27 unit-тестов зелёные, `assembleDebug` собирается):
  - Task 1 привязка+сеть `1471490` (Code.isValidCode, ApiClient.claim, TokenStore, INTERNET, cleartext debug).
  - Task 2 телеметрия `5d633ea` (snapshotBody, snapshotBodyOrNull, SnapshotSender POST+периодика).
  - Task 3 сигнализация `c587cea` (ALLOWED_SIGNAL_TYPES, buildSignalUrl, SignalingClient WebSocket).
  - Task 4 экран `03c1520` (libwebrtc, ScreenPeer, ProjectionRunTest регрессия).
  - Task 5 камера+микрофон `a82cd19` (Modes, CameraPeer, AudioPeer, права CAMERA/RECORD_AUDIO/FGS).
  - Task 6 текст `acba68f` (TextCaptureGate, TextCaptureService, config XML, манифест-service).
  Осталось: проводка MainActivity (привязка→телеметрия→сеансы) — приложение пока показывает старый
  демо-экран, реальный «передатчик» не собран.

## Правила (rulings)

- **Ruling (порядок, от заказчика 2026-12-04):** сначала ВЕСЬ Android, веб-панель потом — под то, что
  реально сделал Android. Приложение-пустышка: минимум UI (ввод кода, статус, согласие), только передаёт
  телеметрию/медиа/текст на сервер; вся логика отображения и управления — в веб-панели.
- Ruling: серверные юнит-тесты следуют существующему паттерну (мок хранилища), интеграция с PostgreSQL
  проверяется отдельно через Docker Compose в конце — цена ошибки: мок может разойтись с реальным SQL,
  поэтому реальные запросы прогоняю отдельно на стенде.
- Ruling: для Android чистая логика тестируется без Android SDK (паттерн `StatusChecks` + JUnit-обёртка +
  `tools/*.sh`); интеграция с Android API (MediaProjection/Camera2/AudioRecord/AccessibilityService)
  проверяется сборкой `assembleDebug` и ручной проверкой на устройстве — физического устройства в среде нет.
- Ruling: libwebrtc-артефакт — `com.infobip:google-webrtc:1.0.45036`, а не `org.webrtc:google-webrtc:1.0.32006`
  (из плана): старая группа отсутствует в Maven Central; Infobip — актуальное зеркало пребилда.
- Ruling: `ScreenCapturerAndroid(Intent, MediaProjection.Callback)` принимает result-Intent проекции,
  НЕ объект `MediaProjection` (он создаётся внутри). `ScreenPeer.start(projectionResultData: Intent, …)`.
- Ruling: микрофон — через `createAudioSource`/`createAudioTrack` libwebrtc (AudioRecord внутри
  JavaAudioDeviceModule), а не ручная обвязка AudioRecord — идиоматично и меньше кода.
- Ruling: сигнальные JSON-сообщения — `{"type":"offer","sdp":{type,sdp}}`, `{"type":"answer","sdp":{…}}`,
  `{"type":"ice","candidate":{sdpMid,sdpMLineIndex,candidate}}`, `{"type":"bye"}`, `{"type":"text","data":…}`.
