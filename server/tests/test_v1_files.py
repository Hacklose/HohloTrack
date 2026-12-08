"""One-shot file relay: device uploads, web downloads (local-only, self-hosted)."""

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import storage


TOKENS = {
    "devtok": {
        "token": "devtok", "participant_id": "p1", "kind": "device",
        "device_id": "d1", "revoked_at": None,
    },
    "webtok": {
        "token": "webtok", "participant_id": "p1", "kind": "web",
        "device_id": None, "revoked_at": None,
    },
    "otherweb": {
        "token": "otherweb", "participant_id": "p2", "kind": "web",
        "device_id": None, "revoked_at": None,
    },
}

DEVICE_ROWS = [{"id": "d1", "label": "Android", "last_seen_at": None}]
OTHER_DEVICE_ROWS = [{"id": "d9", "label": "Other", "last_seen_at": None}]


@pytest.fixture
def files(monkeypatch):
    monkeypatch.setattr(storage, "find_token", lambda t: TOKENS.get(t))
    monkeypatch.setattr(storage, "list_devices", lambda pid: list(DEVICE_ROWS))
    from app.v1 import files as files_mod
    files_mod._STORE.clear()
    files_mod._TOTAL_BYTES = 0
    return TestClient(main.app)


def test_roundtrip_device_uploads_web_downloads(files):
    client = files
    payload = b"\x89PNG\r\n\x1a\n" + b"x" * 1024
    upload = client.post(
        "/api/v1/files/f1",
        content=payload,
        headers={
            "Authorization": "Bearer devtok",
            "X-File-Name": "photo.png",
            "X-File-Mime": "image/png",
        },
    )
    assert upload.status_code == 200
    assert upload.json()["size"] == len(payload)

    download = client.get("/api/v1/files/f1", headers={"Authorization": "Bearer webtok"})
    assert download.status_code == 200
    assert download.content == payload
    assert download.headers["content-type"].startswith("image/png")
    assert "photo.png" in download.headers.get("content-disposition", "")


def test_missing_or_expired_file_404s(files):
    client = files
    assert client.get("/api/v1/files/nope", headers={"Authorization": "Bearer webtok"}).status_code == 404


def test_device_cannot_download_and_web_cannot_upload(files):
    client = files
    # Upload first so the web side has a valid token to be rejected on the download.
    client.post("/api/v1/files/f2", content=b"data", headers={"Authorization": "Bearer devtok"})
    assert client.get("/api/v1/files/f2", headers={"Authorization": "Bearer devtok"}).status_code == 401
    assert client.post("/api/v1/files/f3", content=b"data", headers={"Authorization": "Bearer webtok"}).status_code == 401


def test_foreign_participant_cannot_download(files, monkeypatch):
    client = files
    client.post("/api/v1/files/f4", content=b"secret", headers={"Authorization": "Bearer devtok"})
    monkeypatch.setattr(storage, "list_devices", lambda pid: list(OTHER_DEVICE_ROWS))
    assert client.get("/api/v1/files/f4", headers={"Authorization": "Bearer otherweb"}).status_code == 403
