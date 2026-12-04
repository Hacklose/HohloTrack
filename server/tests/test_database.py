import sys
from types import SimpleNamespace

import pytest

from app.database import DatabaseUnavailable, check_database


@pytest.fixture
def settings(monkeypatch):
    for key, value in {
        "POSTGRES_HOST": "db",
        "POSTGRES_PORT": "5432",
        "POSTGRES_DB": "companion",
        "POSTGRES_USER": "companion",
        "POSTGRES_PASSWORD": "synthetic-test-secret",
    }.items():
        monkeypatch.setenv(key, value)


def test_database_executes_select_one_and_closes(settings, monkeypatch):
    calls = []

    class DriverError(Exception):
        pass

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            calls.append("closed")

        def execute(self, query):
            calls.append(query)
            return SimpleNamespace(fetchone=lambda: (1,))

    def connect(**kwargs):
        calls.append(kwargs)
        return Connection()

    monkeypatch.setitem(sys.modules, "psycopg", SimpleNamespace(connect=connect, Error=DriverError))
    check_database()
    assert calls[0]["host"] == "db"
    assert calls[0]["connect_timeout"] == 2
    assert calls[0]["options"] == "-c statement_timeout=1000"
    assert calls[1:] == ["SELECT 1", "closed"]


def test_database_translates_driver_failure(settings, monkeypatch):
    class DriverError(Exception):
        pass

    def connect(**kwargs):
        raise DriverError("synthetic secret")

    monkeypatch.setitem(sys.modules, "psycopg", SimpleNamespace(connect=connect, Error=DriverError))
    with pytest.raises(DatabaseUnavailable):
        check_database()


def test_database_requires_nonempty_password(settings, monkeypatch):
    monkeypatch.setenv("POSTGRES_PASSWORD", "")
    with pytest.raises(DatabaseUnavailable):
        check_database()
