# Запуск и приёмка MVP (RHEL)

Единая актуальная инструкция запуска **реального продукта MVP** (v1 API + веб-панель +
Android-приложение). Заменяет устаревшие «Stage 01–03» из `README.md`, `docs/demo.md`
и `android/README.md` (те документы описывают старый синтетический demo-профиль).

## Что это за продукт

- **Сервер** — FastAPI v1 API на порту **8000**: привязка устройства
  (`POST /api/v1/pair` → `POST /api/v1/pair/claim`), телеметрия
  (`POST /api/v1/devices/me/snapshot`), жизненный цикл сеанса поддержки
  (`POST /api/v1/devices/me/support-sessions`, затем `/confirm` `/connect` `/activate`
  `/end`), WebSocket-ретранслятор сигналинга
  (`/api/v1/support-sessions/{id}/signal`), сводка диагностики
  (`GET /api/v1/diagnostics`). Состояние: `GET /health/live`, `GET /health/ready`.
  Схема создаётся автоматически при первом обращении (таблицы `v1_*` в PostgreSQL).
- **Веб-панель** — React SPA, раздаётся nginx на порту **80** (полный профиль Compose);
  проксирует `/api/` на API (same-origin). Создание кода привязки, живая диагностика
  устройства (онлайн/офлайн, активный сеанс, телеметрия), приём WebRTC-медиа и текста.
- **Android** — реальная привязка (код на панели → ввод на устройстве → `claim`),
  периодическая отправка снимка (раз в 30 с), жизненный цикл сеанса поддержки,
  сигналинг WebRTC по WebSocket с заголовком `Authorization: Bearer`. Сервер по умолчанию —
  `http://192.168.1.100:8000` (`ConnectionState.kt::DEFAULT_SERVER_URL`), меняется на
  экране привязки. Открытый HTTP разрешён только к адресам локальной сети (LAN).

Профиль **`demo`** (`demo-api` на 8001, `demo-web` на 5173) — это **устаревшая
синтетическая демонстрация** (`app/demo_app.py`, `/demo/snapshot`), не MVP. Он описан
отдельно в конце документа и в `docs/demo.md`.

## Требования

- Docker Engine + Compose v2 (канонический путь, целевой для `compose.yaml`) **или**
  podman с `podman compose` (нативный для RHEL; здесь проверен именно он).
- Для сборки/запуска без Docker: Python 3.12+, Node.js 22, JDK 17+ (проверено на 21),
  Android SDK Platform 35 + Platform Tools (`adb`), `curl`, `openssl`.

## 1. Установка зависимостей (для запуска без Docker и сборки клиентов)

Сервер (venv с зависимостями и тестами):

```bash
cd server
python3 -m venv .venv
.venv/bin/pip install '.[test]'
```

Веб (Node.js 22):

```bash
cd web
npm install
```

Android (JDK 17+, Android SDK Platform 35; `sdk.dir` задаётся в `android/local.properties`,
например `sdk.dir=/home/USER/Android/Sdk`):

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
cd android
# только если gradlew/gradle-wrapper отсутствуют в архиве:
bash tools/bootstrap-wrapper.sh
./gradlew --version
```

## 2. `.env` и проверка Compose

Из корня проекта создайте `.env` с уникальным паролем PostgreSQL (файл в `.gitignore`,
никому не передавайте):

```bash
if [ ! -e .env ]; then
  (umask 077; printf 'POSTGRES_DB=companion\nPOSTGRES_USER=companion\nPOSTGRES_PASSWORD=%s\n' \
    "$(openssl rand -hex 32)" > .env)
fi
```

Не меняйте пароль в `.env` после того, как создан том БД: пароль роли внутри тома сам
не изменится. Проверка конфигурации (используем `config -q`, чтобы полный вывод не
показывал пароль):

```bash
docker compose config -q      # или: podman compose config -q
```

## 3. Запуск полного стека

```bash
docker compose up -d --build     # db + api (8000) + web (80)
docker compose ps                # дождитесь healthy у db и api
```

RHEL-эквивалент без Docker daemon:

```bash
podman compose up -d --build
```

После старта:

- API: `http://127.0.0.1:8000` (Swagger UI — `http://127.0.0.1:8000/docs`).
- Веб-панель: `http://127.0.0.1/` (порт 80). С другой машины LAN —
  `http://<IP-хоста>/`. Браузер ходит только на порт 80 (прокси `/api/`); Android
  обращается к API напрямую на порт **8000**.

Замечания по портам:
- `api` публикуется на `8000:8000` (все интерфейсы), `web` на `80:8080`. Для доступа
  Android по LAN на RHEL откройте порт 8000 в firewalld: `sudo firewall-cmd --add-port=8000/tcp`.
- Порт 80 — привилегированный: обычный `docker compose` (rootful daemon) привязывает его
  без проблем; rootless-`podman compose` может требовать
  `sysctl net.ipv4.ip_unprivileged_port_start=80` либо запуска от root.

## 4. Проверка состояния и контракта (без устройства)

```bash
curl -i http://127.0.0.1:8000/health/live    # ожидается 200 {"status":"ok"}
curl -i http://127.0.0.1:8000/health/ready   # 200 {"status":"ok"}; 503 при недоступной БД
```

Синтетическая привязка (создаёт код и web-токен, реальные данные не требуются):

```bash
curl -i -X POST http://127.0.0.1:8000/api/v1/pair
# ожидается 201 Created с полями code, participant_id, web_token, expires_at
```

Запуск только API напрямую (альтернатива контейнеру, проверен в этой сессии) — против
уже работающего PostgreSQL:

```bash
cd server
export POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5432 \
       POSTGRES_DB=companion POSTGRES_USER=companion POSTGRES_PASSWORD=companion
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

## 5. Привязка реального устройства (полный путь)

1. Откройте веб-панель в браузере (`http://127.0.0.1/` или LAN-адрес), нажмите
   **«Создать код»** — панель покажет 6-значный код.
2. На устройстве откройте приложение, в поле «Адрес сервера» введите адрес API
   (см. ниже), введите код и нажмите **«Подключить»**. Приложение выполнит
   `POST /api/v1/pair/claim` и сохранит `device_token`.
3. Нажмите **«Продолжить»** на панели — она перейдёт к диагностике и покажет устройство.

Адрес сервера на устройстве — один из двух вариантов:

- **Одна LAN (без adb reverse):** устройство в той же сети, адрес
  `http://<IP-хоста>:8000` (порт 8000, не 8001). Порт 8000 должен быть открыт в firewall.
- **USB + adb reverse:** выполняйте `adb` на том же хосте, где работает API:
  ```bash
  adb devices
  adb reverse tcp:8000 tcp:8000     # реальный API — порт 8000, НЕ 8001 (demo)
  adb reverse --list                # проверка
  ```
  На устройстве укажите `http://127.0.0.1:8000`.

Встроенный адрес по умолчанию — `http://192.168.1.100:8000`; при первом запуске
замените его на фактический. Открытый HTTP приложение разрешает только к приватным /
loopback / link-local адресам и именам `.local`; к не-LAN-хосту запрос не отправится.

## 6. Режимы, канал и онбординг (Tasks 5–8)

После привязки панель открывает **постоянный канал** (`/api/v1/channelsignal`,
web-токен в subprotocol) — по нему идут запросы сеансов, управления, скриншотов и
уведомления устройства.

- **Онбординг** в приложении выдаёт разрешения по одному разу, в фиксированном
  порядке: Доступность → Слушатель уведомлений → Показывать уведомления → Камера →
  Микрофон → Захват экрана.
- **Кнопки режимов на панели** («Экран», «Камера», «Микрофон», «Управление») создают
  сеанс (`POST /api/v1/devices/me/support-sessions`) и просят устройство
  присоединиться кадром `{"type":"session"}` в канале.
- **Управление**: клик/колесо по живому видео → тап/свайп в канале
  (координаты пересчитываются из `screen_w`/`screen_h` снимка телеметрии), поле
  ввода → текст, кнопки «Назад/Домой/Recent» → global-действия.
- **Скриншот**: кнопка в плитке «Экран» → чанки `{"type":"screenshot","seq",
  "total","data"}` собираются в модалке панели.
- **Уведомления** приходят кадром `{"type":"notify","app","title","body","time"}`
  в плитку «Уведомления»; кей-лог — кадром `{"type":"text","data"}`.

Ручечная приёмка на устройствах — `docs/acceptance/remote-access.md`.

## 7. Сборка и установка Android APK

```bash
cd android
./gradlew testDebugUnitTest assembleDebug     # тесты + debug APK
# release (без подписи): ./gradlew assembleRelease
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.example.companion/.MainActivity
```

После привязки приложение показывает «Устройство подключено» и начинает раз в 30 с
отправлять снимок (`POST /api/v1/devices/me/snapshot`).

## 8. Проверка подключения и чтение диагностики

На веб-панели карточка устройства должна показывать **«Онлайн»**, класс сети и заряд
(обновляется в пределах интервала снимка). Диагностика API (с web-токеном из шага 4 или
из localStorage панели):

```bash
curl -H "Authorization: Bearer <web_token>" http://127.0.0.1:8000/api/v1/diagnostics
# devices[]: online (TTL 30 с по last_seen_at/collected_at), latest_snapshot, active_session
# events[]:  журнал событий сеансов
```

## 9. Остановка и повторный запуск

```bash
docker compose stop            # остановить, сохранив состояние
docker compose start           # запустить снова
docker compose restart api     # перезапустить только API
docker compose down            # остановить и удалить контейнеры (том postgres_data сохраняется)
```

Не добавляйте `-v` к `down`, если хотите сохранить данные БД.

## 10. Устаревший demo-профиль (необязательно)

Синтетическая демонстрация (`/demo/snapshot`, фиксированные данные, без авторизации) —
**не MVP**. Запускается отдельно и не заменяет реальный v1 API на 8000:

```bash
docker compose --profile demo up -d --build   # demo-api 8001, demo-web 5173
bash tools/verify-demo.sh                     # сквозная проверка демо
docker compose --profile demo stop demo-web demo-api
```

Подробности — в `docs/demo.md`. Порт demo-api — 8001, демо-панель — 5173; не путать с
реальным API (8000) и реальной панелью (80).

## Статус проверки в этой сессии

Проверено на живом стенде (синтетика, 2026-12-04):

- `podman compose config -q` → exit 0 (после создания `.env`).
- Прямой запуск API `server/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000`
  против PostgreSQL 16 (`hohlotrack-pg`): `GET /health/ready` → 200
  `{"status":"ok"}`, `GET /health/live` → 200, `POST /api/v1/pair` → 201 с
  `code`/`participant_id`/`web_token`/`expires_at`.
- `cd web && npm run build` → успех (tsc --noEmit + vite build).
- `cd android && ./gradlew assembleDebug` → BUILD SUCCESSFUL
  (`android/app/build/outputs/apk/debug/app-debug.apk`).

Требует Docker daemon / реального устройства (в этой сессии не выполнялось):

- Полный `docker compose up -d --build` и `podman compose up -d --build` (сборка образов
  и оркестрация контейнеров): Docker daemon в сессии недоступен (permission denied).
- Установка APK на реальное устройство, `adb reverse`, живая WebRTC-медиа/текст по WS —
  только на реальном Android-устройстве. Сценарии ручной приёмки: `docs/acceptance/`.
