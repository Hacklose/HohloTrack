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

## Правила (rulings)

- Ruling: серверные юнит-тесты следуют существующему паттерну (мок хранилища), интеграция с PostgreSQL
  проверяется отдельно через Docker Compose в конце — цена ошибки: мок может разойтись с реальным SQL,
  поэтому реальные запросы прогоняю отдельно на стенде.
