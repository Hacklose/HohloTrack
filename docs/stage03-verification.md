# Stage 03 — отчёт (частично)

## Реализация
- `compose.yaml`: два сервиса в профиле demo, API 8001 и web 5173, привязка localhost.
- `server/app/demo/{routes,storage,__init__}.py`, `server/app/demo_app.py`, `server/tests/test_demo.py`: отдельный ASGI entrypoint и REST, фиксированный payload, UUID/UTC, PostgreSQL upsert одной строки. Основной app.main и прежние health routes не изменялись.
- `contracts/demo-openapi.json`: новый контракт; прежний контракт сохранён.
- `web/`: React/TypeScript/Vite, nginx, Dockerfile, тесты модели состояния.
- `android/app/build.gradle.kts`, `MainActivity.kt`, `src/debug/`, `src/release/`: debug-only конфигурация/кнопка/клиент, release no-op без URL/INTERNET, локальные показатели не отправляются.
- `docs/demo.md`, `tools/verify-demo.sh`, README, .env.example, .gitignore: инструкции для RHEL и проверка API/БД/прокси.

## Фактические проверки
- `cd server && python -m pytest -q`: 17 passed (8 старых, 9 новых; в 8 из новых тестов подмена хранилища). До реализации новые тесты не могли импортировать отсутствующие маршруты.
- `cd web && npm test`: 5 passed (глобальный tsc и Node; проверка TS-модели состояния, не React DOM).
- `cd android && bash tools/test-core.sh`: 8 passed (существующая локальная Kotlin-логика, не HTTP-клиент).
- `bash -n tools/verify-demo.sh`, PyYAML parse, XML parse, проверка разделения source sets и loopback: успешно.
- `npm install`: не завершился в ограниченное время; `npm run build`: ошибка TS2307 отсутствуют react/react-dom и связанные типы, JSX-проверка не пройдена. Нет package-lock.json; создать при успешном npm install, затем использовать npm ci. Vite 6.4.6 выбран по списку npm; зависимости не установлены здесь.
- Docker, PostgreSQL (включая psycopg), Android SDK, Gradle отсутствуют в этой среде: контейнеры, SQL на настоящей БД, assembleDebug/assembleRelease, merged manifest, APK, ручная кнопка и UI не проверены. Не считаются пройденными.

## Приёмка
- Маршрут по умолчанию отсутствует — подтверждено HTTP-тестом ASGI.
- Совпадение UUID/UTC после рестарта API и в PostgreSQL/карточке — требуется реальная проверка; команды в docs/demo.md и tools/verify-demo.sh.
- Debug-only кнопка/URL — разделено в исходниках, требуется сборка обоих вариантов и проверка APK.
- Следующий этап: после приёмки создать основные таблицы и миграции, не использовать demo_snapshot для настоящей телеметрии.
