# SDD ledger — план: docs/superpowers/plans/2026-12-04-mvp-plan.md

База: коммит `bb029c6` (исходный код Stage 01–03 + частичный Stage 27).

## Прогресс

- **Foundation** — готово: git init, baseline `bb029c6`, дизайн-док и план записаны.
- **Task 1 (Phase 0, окружение)** — В РАБОТЕ (фоновый скрипт `.setup/phase0.sh`, лог `.setup/phase0.log`):
  JDK 21 + Android SDK (platform 35, build-tools 35.0.0, platform-tools) + Gradle 8.9 + smoke `assembleDebug`.
  Ruling: RHEL 10 не имеет `java-17-openjdk-devel`; используем JDK 21 (AGP 8.7.3/Gradle 8.9 поддерживают),
  при этом `jvmTarget=17` сохранён — цена ошибки: локальные отличия от чужого JDK 17, маловероятно.
- **Task 2 (Phase 1, сервер)** — НАЧАТ: venv `.venv` с fastapi/psycopg/pytest, baseline `17 passed`.

## Правила (rulings)

- Ruling: серверные юнит-тесты следуют существующему паттерну (мок хранилища), интеграция с PostgreSQL
  проверяется отдельно через Docker Compose в конце — цена ошибки: мок может разойтись с реальным SQL,
  поэтому реальные запросы прогоняю отдельно на стенде.
