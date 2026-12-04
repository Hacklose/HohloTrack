"""Persistent storage for the v1 product API (real device data, local-only)."""

import os
from contextlib import contextmanager

from app.database import DatabaseUnavailable
from app.v1 import pairing


@contextmanager
def connection():
    """Open a connection, ensure the v1 schema exists, yield it.

    Mirrors app.demo.storage.connection; the advisory lock serializes
    first-time schema creation so concurrent starts do not race.
    """
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError as exc:
        raise DatabaseUnavailable("Database driver unavailable") from exc
    try:
        with psycopg.connect(
            host=os.environ["POSTGRES_HOST"], port=int(os.environ["POSTGRES_PORT"]),
            dbname=os.environ["POSTGRES_DB"], user=os.environ["POSTGRES_USER"],
            password=os.environ["POSTGRES_PASSWORD"], connect_timeout=2,
            options="-c statement_timeout=2000 -c timezone=UTC", row_factory=dict_row,
        ) as conn:
            conn.execute("SELECT pg_advisory_xact_lock(301001)")
            conn.execute("""CREATE TABLE IF NOT EXISTS v1_participants (
                id uuid PRIMARY KEY,
                created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
            )""")
            conn.execute("""CREATE TABLE IF NOT EXISTS v1_pairing_codes (
                code char(6) PRIMARY KEY,
                participant_id uuid NOT NULL REFERENCES v1_participants(id),
                expires_at timestamptz NOT NULL,
                claimed_at timestamptz,
                claimed_by uuid
            )""")
            conn.execute("""CREATE TABLE IF NOT EXISTS v1_devices (
                id uuid PRIMARY KEY,
                participant_id uuid NOT NULL REFERENCES v1_participants(id),
                label text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                last_seen_at timestamptz
            )""")
            conn.execute("""CREATE TABLE IF NOT EXISTS v1_tokens (
                token text PRIMARY KEY,
                participant_id uuid NOT NULL REFERENCES v1_participants(id),
                kind text NOT NULL CHECK (kind IN ('device', 'web')),
                device_id uuid REFERENCES v1_devices(id),
                created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                revoked_at timestamptz
            )""")
            yield conn
    except (psycopg.Error, KeyError, ValueError) as exc:
        raise DatabaseUnavailable("v1 storage unavailable") from exc


def create_participant(participant_id: str) -> None:
    with connection() as conn:
        conn.execute("INSERT INTO v1_participants (id) VALUES (%s)", (participant_id,))


def create_pairing(participant_id: str, code: str, expires_at) -> None:
    with connection() as conn:
        conn.execute(
            "INSERT INTO v1_pairing_codes (code, participant_id, expires_at) VALUES (%s, %s, %s)",
            (code, participant_id, expires_at),
        )


def find_pairing(code: str):
    with connection() as conn:
        return conn.execute(
            "SELECT code, participant_id, expires_at, claimed_at FROM v1_pairing_codes WHERE code = %s",
            (code,),
        ).fetchone()


def mark_pairing_claimed(code: str, device_id: str) -> None:
    with connection() as conn:
        conn.execute(
            "UPDATE v1_pairing_codes SET claimed_at = CURRENT_TIMESTAMP, claimed_by = %s WHERE code = %s",
            (device_id, code),
        )


def create_device(device_id: str, participant_id: str, label: str) -> None:
    with connection() as conn:
        conn.execute(
            "INSERT INTO v1_devices (id, participant_id, label) VALUES (%s, %s, %s)",
            (device_id, participant_id, label),
        )


def issue_token(participant_id: str, kind: str, device_id: str | None = None) -> str:
    token = pairing.generate_token()
    with connection() as conn:
        conn.execute(
            "INSERT INTO v1_tokens (token, participant_id, kind, device_id) VALUES (%s, %s, %s, %s)",
            (token, participant_id, kind, device_id),
        )
    return token


def find_token(token: str):
    with connection() as conn:
        return conn.execute(
            "SELECT token, participant_id, kind, device_id, revoked_at FROM v1_tokens WHERE token = %s",
            (token,),
        ).fetchone()


def touch_device(device_id: str) -> None:
    with connection() as conn:
        conn.execute(
            "UPDATE v1_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE id = %s",
            (device_id,),
        )
