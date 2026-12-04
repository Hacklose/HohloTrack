import random
import string
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import pairing, storage


def test_generate_code_is_six_digits():
    code = pairing.generate_code()
    assert len(code) == 6
    assert code.isdigit()


def test_generate_token_is_opaque_and_unique():
    a = pairing.generate_token()
    b = pairing.generate_token()
    assert a and a != b
    assert len(a) >= 32


@pytest.fixture
def pair_api(monkeypatch):
    state = {"participants": [], "codes": {}, "devices": [], "tokens": []}

    def create_participant(pid):
        state["participants"].append(pid)

    def create_pairing(pid, code, expires_at):
        state["codes"][code] = {
            "participant_id": pid,
            "expires_at": expires_at,
            "claimed_at": None,
            "claimed_by": None,
            "failed_attempts": 0,
            "locked_until": None,
        }

    def find_pairing(code):
        return state["codes"].get(code)

    def claim_pairing(code, device_id):
        row = state["codes"].get(code)
        if row is None or row["claimed_at"] is not None:
            return None
        if datetime.now(timezone.utc) > row["expires_at"]:
            return None
        row["claimed_at"] = datetime.now(timezone.utc)
        row["claimed_by"] = device_id
        return row["participant_id"]

    def record_failed_attempt(code):
        row = state["codes"].get(code)
        if row is None:
            return 0
        row["failed_attempts"] += 1
        if row["failed_attempts"] >= pairing.MAX_FAILED_ATTEMPTS:
            row["locked_until"] = datetime.now(timezone.utc) + timedelta(
                seconds=pairing.LOCKOUT_SECONDS
            )
        return row["failed_attempts"]

    def create_device(device_id, pid, label):
        state["devices"].append({"id": device_id, "participant_id": pid, "label": label})

    def issue_token(pid, kind, device_id=None):
        tok = f"tok-{kind}-{len(state['tokens'])}"
        state["tokens"].append(tok)
        return tok

    for name, fn in {
        "create_participant": create_participant,
        "create_pairing": create_pairing,
        "find_pairing": find_pairing,
        "claim_pairing": claim_pairing,
        "record_failed_attempt": record_failed_attempt,
        "create_device": create_device,
        "issue_token": issue_token,
    }.items():
        monkeypatch.setattr(storage, name, fn)
    return TestClient(main.app), state


def test_pair_creates_code_and_web_token(pair_api):
    client, state = pair_api
    response = client.post("/api/v1/pair")
    assert response.status_code == 201
    data = response.json()
    assert len(data["code"]) == 6 and data["code"].isdigit()
    assert data["participant_id"] and data["web_token"]
    assert len(state["participants"]) == 1
    expires = datetime.fromisoformat(data["expires_at"].replace("Z", "+00:00"))
    assert timedelta(minutes=9) < expires - datetime.now(timezone.utc) < timedelta(minutes=11)


def test_claim_returns_device_token(pair_api):
    client, state = pair_api
    code = client.post("/api/v1/pair").json()["code"]
    response = client.post("/api/v1/pair/claim", json={"code": code})
    assert response.status_code == 200
    data = response.json()
    assert data["device_id"] and data["device_token"]
    assert len(state["devices"]) == 1


def test_claim_unknown_code_is_404(pair_api):
    client, _ = pair_api
    assert client.post("/api/v1/pair/claim", json={"code": "000000"}).status_code == 404


def test_claim_expired_code_is_409(pair_api):
    client, state = pair_api
    code = client.post("/api/v1/pair").json()["code"]
    state["codes"][code]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    assert client.post("/api/v1/pair/claim", json={"code": code}).status_code == 409


def test_claim_reused_code_is_409(pair_api):
    client, _ = pair_api
    code = client.post("/api/v1/pair").json()["code"]
    assert client.post("/api/v1/pair/claim", json={"code": code}).status_code == 200
    assert client.post("/api/v1/pair/claim", json={"code": code}).status_code == 409


def test_claim_rate_limited(pair_api):
    client, _ = pair_api
    code = client.post("/api/v1/pair").json()["code"]
    assert client.post("/api/v1/pair/claim", json={"code": code}).status_code == 200
    for attempt in range(1, pairing.MAX_FAILED_ATTEMPTS + 1):
        response = client.post("/api/v1/pair/claim", json={"code": code})
        assert response.status_code == (429 if attempt >= pairing.MAX_FAILED_ATTEMPTS else 409)
    # The code is now locked out: further attempts stay 429 without consuming more attempts.
    assert client.post("/api/v1/pair/claim", json={"code": code}).status_code == 429


def test_pair_code_collision_retries(pair_api, monkeypatch):
    client, state = pair_api
    codes = iter(["111111", "222222"])
    monkeypatch.setattr(pairing, "generate_code", lambda: next(codes))

    def create_pairing_retry(pid, code, expires_at):
        if code == "111111":
            raise storage.PairingCodeCollision(code)
        state["codes"][code] = {
            "participant_id": pid,
            "expires_at": expires_at,
            "claimed_at": None,
            "claimed_by": None,
            "failed_attempts": 0,
            "locked_until": None,
        }

    monkeypatch.setattr(storage, "create_pairing", create_pairing_retry)

    response = client.post("/api/v1/pair")
    assert response.status_code == 201
    assert response.json()["code"] == "222222"
    assert "111111" not in state["codes"]


# --- Real-PostgreSQL integration tests (skip when no DB is reachable). ---
# These exercise the actual SQL gate, because the atomicity guarantee lives in
# the database statement, not in a mock. They run only when POSTGRES_HOST is
# reachable (e.g. the compose.yaml `db` service); otherwise they skip.


@pytest.fixture
def pg():
    from app.database import DatabaseUnavailable, check_database

    try:
        check_database()
    except DatabaseUnavailable as exc:
        pytest.skip(f"PostgreSQL not reachable: {exc}")
    return storage


def _cleanup_participant(participant_id: str) -> None:
    with storage.connection() as conn:
        conn.execute("DELETE FROM v1_tokens WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_devices WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_pairing_codes WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_participants WHERE id = %s", (participant_id,))


def test_claim_pairing_sequential_reuse_returns_none(pg):
    participant_id = str(uuid4())
    try:
        storage.create_participant(participant_id)
        code = "".join(random.choices(string.digits, k=6))
        storage.create_pairing(
            participant_id, code, datetime.now(timezone.utc) + timedelta(seconds=pairing.CODE_TTL_SECONDS)
        )
        assert storage.claim_pairing(code, str(uuid4())) == participant_id
        assert storage.claim_pairing(code, str(uuid4())) is None
    finally:
        _cleanup_participant(participant_id)


def test_claim_concurrent_single_token(pg):
    participant_id = str(uuid4())
    try:
        storage.create_participant(participant_id)
        code = "".join(random.choices(string.digits, k=6))
        storage.create_pairing(
            participant_id, code, datetime.now(timezone.utc) + timedelta(seconds=pairing.CODE_TTL_SECONDS)
        )
        device_ids = [str(uuid4()) for _ in range(8)]
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(storage.claim_pairing, [code] * 8, device_ids))
        successes = [r for r in results if r is not None]
        assert successes == [participant_id]
    finally:
        _cleanup_participant(participant_id)
