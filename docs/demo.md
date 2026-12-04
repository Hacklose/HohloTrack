# Этап 03 — локальная сквозная демонстрация на RHEL

## Запуск (Docker Engine + Compose)

Из корня проекта; если `.env` уже существует и БД работает, не меняйте пароль.

```bash
if [ ! -e .env ]; then
  (umask 077; printf 'POSTGRES_DB=companion\nPOSTGRES_USER=companion\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env)
fi
sudo docker compose config -q
sudo docker compose up -d --build
curl -i http://127.0.0.1:8000/demo/snapshot # ожидается 404
sudo docker compose --profile demo up -d --build
sudo docker compose --profile demo ps
```

Обычный API остаётся на 8000, demo-api — 8001, веб — 5173. Все три порта привязаны к loopback RHEL. PostgreSQL не публикуется. По умолчанию профиль demo не запускается. Не публикуйте его в LAN или интернете: этот стенд не имеет пользовательской авторизации и хранит только фиксированные синтетические данные. Если ранее включали профиль, остановите его явно (обычная команда up не выключает уже работающие контейнеры).

Веб открывать **в браузере внутри RHEL**: http://127.0.0.1:5173. Если с Windows нужен доступ, используйте локальный SSH-туннель до своей VM, не открывайте порт наружу. При первом запуске без снимка карточка показывает «Нет данных».

## Android

Android Studio / SDK 35, JDK 17, ADB. На VM эмулятору может понадобиться nested virtualization; можно подключить собственный телефон через USB passthrough. Выполнять ADB в RHEL, который запускает Docker, не на другом хосте. Инструкции SDK — android/README.md.

```bash
cd android
bash tools/bootstrap-wrapper.sh
./gradlew testDebugUnitTest assembleDebug assembleRelease
adb devices
adb reverse tcp:8001 tcp:8001
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Если несколько устройств, добавьте `adb -s SERIAL ...`. Для стандартного Android Emulator `adb reverse` также направляет loopback Android в loopback хоста ADB (RHEL); `10.0.2.2` не требуется. Проверка: `adb reverse --list`. В debug URL задан через BuildConfig; `-PdemoPort=8001` по умолчанию. При смене порта согласовать порт Compose и обе стороны ADB reverse. В debug-манифесте INTERNET и исключение cleartext только для 127.0.0.1. Release не содержит URL, INTERNET, кнопку или реализацию HTTP-клиента. Проверить merged manifests в Android Studio и APK Analyzer; открыть release на устройстве после подписания (assembleRelease обычно даёт неподписанный APK).

Откройте приложение, нажмите «Отправить тестовый снимок». Запишите UUID/UTC из ответа. В веб-панели нажмите «Обновить», сравните точные строки. После рестарта `sudo docker compose --profile demo restart demo-api` дождитесь готовности и обновите карточку; данные должны совпасть. Реальные показания батареи и сети не передаются. Не нажимайте кнопку повторно во время сравнения, поскольку POST заменяет последний снимок.

## Команды проверок

```bash
# из корня проекта
sudo docker compose exec -T api python -m pytest -q -p no:cacheprovider
bash tools/verify-demo.sh
```

Скрипт проверяет 404 обычного API, POST, перезапуск demo-api, совпадение UUID и времени с PostgreSQL и веб-прокси. Он заменяет только синтетический снимок, поэтому выполните его до ручной проверки Android или после неё отдельно. Скрипт не проверяет визуальный UI и APK.

Ручная проверка API без телефона:
```bash
curl -i -H 'Content-Type: application/json' -d '{"battery_percent":68,"network":"wifi"}' http://127.0.0.1:8001/demo/snapshot
curl -i http://127.0.0.1:8001/demo/snapshot
```

Проверка веб-сборки выполняется Dockerfile (`npm test && npm run build`); отдельно при установленном Node.js 22:
```bash
cd web
npm install
npm test
npm run build
```

Для завершения: отключите demo-сервисы, сохранив данные БД:
```bash
sudo docker compose --profile demo stop demo-web demo-api
sudo docker compose --profile demo rm -f demo-web demo-api
adb reverse --remove tcp:8001
```
Не используйте `down -v`, если хотите сохранить данные.

## Контракт
POST /demo/snapshot принимает только {"battery_percent":68,"network":"wifi"}; лишние поля запрещены. 201 возвращает id UUID, collected_at UTC, battery_percent, network. GET тот же ресурс: 200 или 404 при пустой таблице. 422 для неверного тела, 503 при ошибке БД. UUID и время генерируются сервером/БД; в таблице одна запись, без идентификаторов устройств. `contracts/demo-openapi.json` — отдельный контракт; Stage 01 `contracts/openapi.json` не меняется. Nginx проксирует GET к demo-api, а Android отправляет POST напрямую. На следующем этапе создаются основные таблицы/миграции, не используйте demo_snapshot как реальную телеметрию.
