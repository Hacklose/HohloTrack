from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from app import main
from app.database import DatabaseUnavailable

PATH = '/demo/snapshot'


def test_default_route_absent():
    client = TestClient(main.app)
    assert client.get(PATH).status_code == 404
    assert client.post(PATH, json={'battery_percent': 68, 'network': 'wifi'}).status_code == 404
    assert PATH not in client.get('/openapi.json').json()['paths']


@pytest.fixture
def demo(monkeypatch):
    from app.demo import routes
    from app.demo_app import app
    rows = []
    def save():
        row = dict(id=uuid4(), collected_at=datetime.now(timezone.utc), battery_percent=68, network='wifi')
        rows.append(row)
        return row
    monkeypatch.setattr(routes, 'save_snapshot', save)
    monkeypatch.setattr(routes, 'latest_snapshot', lambda: rows[-1] if rows else None)
    return TestClient(app), rows


def test_empty(demo):
    client, _ = demo
    assert client.get(PATH).status_code == 404


def test_round_trip(demo):
    client, rows = demo
    response = client.post(PATH, json={'battery_percent': 68, 'network': 'wifi'})
    assert response.status_code == 201
    data = response.json()
    assert UUID(data['id']) == rows[0]['id']
    assert datetime.fromisoformat(data['collected_at'].replace('Z', '+00:00')) == rows[0]['collected_at']
    assert data['battery_percent'] == 68 and data['network'] == 'wifi'
    assert client.get(PATH).json() == data


@pytest.mark.parametrize('payload', [
    {'battery_percent': 69, 'network': 'wifi'},
    {'battery_percent': 68, 'network': 'cellular'},
    {'battery_percent': 68, 'network': 'wifi', 'device_id': 'real'},
    {'battery_percent': '68', 'network': 'wifi'},
    {},
])
def test_rejects_non_demo_payload(demo, payload):
    client, rows = demo
    assert client.post(PATH, json=payload).status_code == 422
    assert not rows


def test_database_error_hidden(demo, monkeypatch):
    from app.demo import routes
    def fail():
        raise DatabaseUnavailable('secret')
    monkeypatch.setattr(routes, 'save_snapshot', fail)
    monkeypatch.setattr(routes, 'latest_snapshot', fail)
    client, _ = demo
    for response in (client.get(PATH), client.post(PATH, json={'battery_percent': 68, 'network': 'wifi'})):
        assert response.status_code == 503
        assert 'secret' not in response.text
