# Server v1 API — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended)
> or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Реализовать оставшуюся часть серверного `/api/v1` — auth, телеметрию, сеансы поддержки,
WebSocket-сигнализацию и диагностику — поверх существующей привязки.

**Architecture:** FastAPI-маршруты тонкие, бизнес-логика в чистом модуле (`sessions.py` — машина
состояний без I/O), доступ к БД изолирован в `storage.py` (по образцу `app/demo/storage.py`,
таблицы создаются `CREATE TABLE IF NOT EXISTS` при старте). Юнит-тесты мокают `storage`;
интеграция с PostgreSQL проверяется отдельно на Docker-стенде.

**Tech Stack:** FastAPI 0.128.2, psycopg 3.2.9, Pydantic v2, Starlette WebSocket.

**Spec:** `docs/superpowers/specs/2026-12-04-mvp-design.md` (разделы «Сервер», «Протокол»).

## Global Constraints

- Существующие `/health/*` и `/demo/*` не изменяются; новое — только под `/api/v1/*`.
- Токены — непрозрачные (`secrets.token_urlsafe(32)`), хранятся в `v1_tokens`, ревокабельны.
- Сеть: значения `wifi | cellular | ethernet | none | other | unknown` (совпадает с enum `Transport` на Android).
- Заряд: целое `0..100`; `charging` — `bool | null`.
- Режимы сеанса: `screen | camera | mic`; состояния `draft → awaiting_consent → connecting → active → ended`.
- Причины окончания: `user_stopped | participant_left | expired | permission_lost | system_stopped | revoked | connection_lost`.
- Никакого хранения медиа/перехваченного текста на сервере (только `text_events` в момент сеанса, без записи «на потом»).
- 401 при отсутствии/неизвестном/отозванном токене, без раскрытия деталей; 404 для чужого ресурса; 422 для невалидного тела.

## Review Focus

1. Неверный `battery_percent` (например `-1`, `101`) → 422, запись не создаётся.
2. Токен не из `Authorization: Bearer` (пустой, другой схемы) → 401, без стека/деталей в ответе.
3. Завершение уже завершённого сеанса → 200 (идемпотентно), старый ID не «воскресает».
4. `confirm`/`activate`/`end` на сеансе чужого участника/устройства → 404 (проверка области), не 500.
5. Сигнализация на завершённом сеансе → сообщение не доставляется, соединение закрывается.

---

### Task 1: Auth — Bearer-токены

**Files:**
- Modify: `server/app/v1/storage.py` (добавить `find_token`, `touch_device`)
- Create: `server/app/v1/auth.py`
- Test: `server/tests/test_v1_auth.py`

**Interfaces:**
- Produces: `storage.find_token(token: str) -> dict | None` (строки `v1_tokens`); `storage.touch_device(device_id: str) -> None`;
  `auth.require_token(authorization: str | None) -> dict` (FastAPI-зависимость, возвращает запись токена,
  кидает `HTTPException(401)`); `auth.require_device(token=Depends(require_token)) -> dict` (401 если `kind != 'device'`);
  `auth.require_web(token=Depends(require_token)) -> dict` (401 если `kind != 'web'`).

- [ ] **Step 1: Write the failing test** — `test_v1_auth.py`: `require_token` возвращает запись при `"Bearer <tok>"`;
  возвращает 401 при отсутствии заголовка, при схеме не `Bearer`, и при `find_token -> None`; `require_device` отдаёт 401 для `kind='web'`;
  `require_web` отдаёт 401 для `kind='device'`. Использовать `monkeypatch` на `storage.find_token`.

- [ ] **Step 2: Run to verify fails** — `pytest tests/test_v1_auth.py -q` → FAIL (нет `app.v1.auth`).

- [ ] **Step 3: Implement** `require_token`/`require_device`/`require_web` в `auth.py`; `find_token`/`touch_device` в `storage.py`
  (SQL: `SELECT token, participant_id, kind, device_id, revoked_at FROM v1_tokens WHERE token = %s`; `UPDATE v1_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE id = %s`).

- [ ] **Step 4: Run to verify passes** — `pytest tests/test_v1_auth.py -q` → PASS.

- [ ] **Step 5: Commit** — `git add server/app/v1/auth.py server/app/v1/storage.py server/tests/test_v1_auth.py && git commit -m "feat(server): v1 bearer-token auth"`.

### Task 2: Telemetry — приём и чтение снимка

**Files:**
- Modify: `server/app/v1/storage.py` (`save_telemetry`, `latest_telemetry`, `list_devices`)
- Create: `server/app/v1/telemetry.py` (валидация сети)
- Create: `server/app/v1/telemetry_routes.py` (или расширить `routes.py`)
- Test: `server/tests/test_v1_telemetry.py`

**Interfaces:**
- Consumes: `auth.require_device`, `auth.require_web`.
- Produces: `telemetry.NETWORKS = frozenset({'wifi','cellular','ethernet','none','other','unknown'})`;
  `storage.save_telemetry(device_id, battery_percent, charging, network, collected_at) -> dict` (возвращает `id, battery_percent, charging, network, collected_at`);
  `storage.latest_telemetry(device_id) -> dict | None`; `storage.list_devices(participant_id) -> list[dict]`.
- Эндпоинты: `POST /api/v1/devices/me/snapshot` (device) — тело `{battery_percent:int, charging:bool|null, network:str}`,
  201 → `{id, battery_percent, charging, network, collected_at}`; `GET /api/v1/devices/me/snapshot/latest` (device/web) → 200 или 404;
  `GET /api/v1/devices/me` (web) → список устройств участника.

- [ ] **Step 1: Write the failing test** — валидный POST → 201 и эхо полей; `battery_percent` вне `0..100` → 422;
  `network` не из списка → 422; GET latest без записей → 404; GET latest после POST → совпадает; `GET /devices/me` возвращает список.
  Мок `storage` и `auth`.

- [ ] **Step 2: Run to verify fails** — `pytest tests/test_v1_telemetry.py -q` → FAIL.

- [ ] **Step 3: Implement** модели Pydantic + маршруты + `telemetry.NETWORKS` + storage-функции
  (таблица `v1_telemetry(id uuid pk, device_id uuid ref, battery_percent int check 0..100, charging boolean, network text, collected_at timestamptz, created_at timestamptz default now)`).

- [ ] **Step 4: Run to verify passes** — `pytest tests/test_v1_telemetry.py -q` → PASS.

- [ ] **Step 5: Commit** — `git add server/app/v1/ server/tests/test_v1_telemetry.py && git commit -m "feat(server): v1 telemetry ingest and read"`.

### Task 3: Session state machine (чистая логика)

**Files:**
- Create: `server/app/v1/sessions.py`
- Test: `server/tests/test_v1_sessions.py`

**Interfaces:**
- Produces: `sessions.MODES = frozenset({'screen','camera','mic'})`;
  `sessions.STATES = ('draft','awaiting_consent','connecting','active','ended')`;
  `sessions.END_REASONS = frozenset({'user_stopped','participant_left','expired','permission_lost','system_stopped','revoked','connection_lost'})`;
  `sessions.transition(state: str, event: str) -> str` — допустимые пары: `draft+confirm→awaiting_consent`,
  `awaiting_consent+connect→connecting`, `connecting+activate→active`, и `end` из `draft|awaiting_consent|connecting|active→ended`;
  иначе `ValueError`.

- [ ] **Step 1: Write the failing test** — каждый легальный переход; `end` из любого неконечного состояния; нелегальные
  (`draft→activate`, `ended→confirm`, `active→confirm`, неизвестный event) → `ValueError`.

- [ ] **Step 2: Run to verify fails** — `pytest tests/test_v1_sessions.py -q` → FAIL.

- [ ] **Step 3: Implement** `sessions.transition` (таблица переходов, без I/O).

- [ ] **Step 4: Run to verify passes** — `pytest tests/test_v1_sessions.py -q` → PASS.

- [ ] **Step 5: Commit** — `git add server/app/v1/sessions.py server/tests/test_v1_sessions.py && git commit -m "feat(server): v1 support-session state machine"`.

### Task 4: Session routes + хранение

**Files:**
- Modify: `server/app/v1/storage.py` (`create_session`, `get_session`, `update_session_state`, `record_event`)
- Create: `server/app/v1/session_routes.py`
- Test: `server/tests/test_v1_session_routes.py`

**Interfaces:**
- Consumes: `auth.require_device`/`require_web`, `sessions.transition`, `sessions.MODES`/`END_REASONS`.
- Produces: `storage.create_session(session_id, device_id, participant_id, mode) -> dict`;
  `storage.get_session(session_id) -> dict | None`; `storage.update_session_state(session_id, state, **time_fields) -> dict`;
  `storage.record_event(session_id, kind, payload) -> None`.
- Эндпоинты: `POST /api/v1/devices/me/support-sessions` (device, `{mode}`) → 201 (state `draft`);
  `POST /api/v1/support-sessions/{id}/confirm` → `awaiting_consent`; `.../connect` → `connecting`;
  `.../activate` → `active`; `.../end` (device/web, `{reason}`) → `ended` (идемпотентно). Чужой сеанс → 404; невалидный `mode`/`reason` → 422.

- [ ] **Step 1: Write the failing test** — create/confirm/connect/activate happy-path; `end` идемпотентен (повторный `end` → 200, `end_reason` сохранён);
  `end` с невалидным `reason` → 422; `mode` не из `MODES` → 422; `confirm` на чужом сеансе (другой `device_id`) → 404.

- [ ] **Step 2: Run to verify fails** — `pytest tests/test_v1_session_routes.py -q` → FAIL.

- [ ] **Step 3: Implement** маршруты + storage (таблицы `v1_support_sessions`, `v1_session_events`).

- [ ] **Step 4: Run to verify passes** — `pytest tests/test_v1_session_routes.py -q` → PASS.

- [ ] **Step 5: Commit** — `git add server/app/v1/ server/tests/test_v1_session_routes.py && git commit -m "feat(server): v1 support-session routes"`.

### Task 5: Signaling (WebSocket) + diagnostics

**Files:**
- Create: `server/app/v1/signaling.py`
- Create: `server/app/v1/diagnostics.py`
- Test: `server/tests/test_v1_signaling.py`

**Interfaces:**
- Consumes: `auth` (токен из `?token=`), `storage.get_session`, `storage.find_token`, `storage.record_event`.
- Produces: `WS /api/v1/support-sessions/{id}/signal` — ретранслирует сообщения `offer|answer|ice|bye|text` между двумя
  участниками сеанса; при `bye`/отключении закрывает второй конец; на завершённом сеансе — не принимает.
  `GET /api/v1/diagnostics` (web) — сводка по устройствам участника (последний снимок, состояние сеанса, последние события).

- [ ] **Step 1: Write the failing test** — allowlist: сообщение вне `{offer,answer,ice,bye,text}` игнорируется;
  подключение с неверным токеном → закрывается; ретрансляция между двумя участниками; `bye` доходит до второго.

- [ ] **Step 2: Run to verify fails** — `pytest tests/test_v1_signaling.py -q` → FAIL.

- [ ] **Step 3: Implement** `signaling.py` (in-memory manager соединений) + `diagnostics.py`.

- [ ] **Step 4: Run to verify passes** — `pytest tests/test_v1_signaling.py -q` → PASS.

- [ ] **Step 5: Commit** — `git add server/app/v1/signaling.py server/app/v1/diagnostics.py server/tests/test_v1_signaling.py && git commit -m "feat(server): v1 signaling and diagnostics"`.
