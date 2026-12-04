from datetime import datetime, timedelta, timezone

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
        state["codes"][code] = {"participant_id": pid, "expires_at": expires_at, "claimed_at": None}

    def find_pairing(code):
        return state["codes"].get(code)

    def mark_pairing_claimed(code, device_id):
        state["codes"][code]["claimed_at"] = datetime.now(timezone.utc)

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
        "mark_pairing_claimed": mark_pairing_claimed,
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
