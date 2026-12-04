from fastapi.testclient import TestClient

from app import main
from app.database import DatabaseUnavailable


def test_live_does_not_need_database(monkeypatch):
    def unavailable():
        raise AssertionError("Liveness must not call the database")

    monkeypatch.setattr(main, "check_database", unavailable)
    response = TestClient(main.app).get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_when_database_responds(monkeypatch):
    monkeypatch.setattr(main, "check_database", lambda: None)
    response = TestClient(main.app).get("/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_hides_internal_error_and_live_stays_up(monkeypatch):
    def unavailable():
        raise DatabaseUnavailable("internal-host secret-password")

    monkeypatch.setattr(main, "check_database", unavailable)
    client = TestClient(main.app)
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
    assert "secret-password" not in response.text
    assert "internal-host" not in response.text
    assert client.get("/health/live").status_code == 200


def test_ready_recovers_after_failure(monkeypatch):
    def unavailable():
        raise DatabaseUnavailable()

    client = TestClient(main.app)
    monkeypatch.setattr(main, "check_database", unavailable)
    assert client.get("/health/ready").status_code == 503
    monkeypatch.setattr(main, "check_database", lambda: None)
    assert client.get("/health/ready").status_code == 200


def test_openapi_documents_health_contract():
    schema = TestClient(main.app).get("/openapi.json").json()
    assert "200" in schema["paths"]["/health/live"]["get"]["responses"]
    responses = schema["paths"]["/health/ready"]["get"]["responses"]
    assert {"200", "503"} <= responses.keys()
