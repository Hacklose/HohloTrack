"""Persistent storage for the v1 product API (real device data, local-only)."""

import os
from contextlib import contextmanager
from uuid import uuid4

import psycopg

from app.database import DatabaseUnavailable
from app.v1 import pairing


class PairingCodeCollision(Exception):
    """A generated pairing code already exists and a fresh one must be minted."""


def _ensure_schema(conn) -> None:
    """Create the v1 schema if absent (DDL only; caller holds the advisory lock)."""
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
        claimed_by uuid,
        failed_attempts int NOT NULL DEFAULT 0,
        locked_until timestamptz
    )""")
    # Migrate pre-existing databases that predate the rate-limit columns.
    conn.execute(
        "ALTER TABLE v1_pairing_codes ADD COLUMN IF NOT EXISTS "
        "failed_attempts int NOT NULL DEFAULT 0"
    )
    conn.execute(
        "ALTER TABLE v1_pairing_codes ADD COLUMN IF NOT EXISTS locked_until timestamptz"
    )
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
    conn.execute("""CREATE TABLE IF NOT EXISTS v1_telemetry (
        id uuid PRIMARY KEY,
        device_id uuid NOT NULL REFERENCES v1_devices(id),
        battery_percent int NOT NULL CHECK (battery_percent >= 0 AND battery_percent <= 100),
        charging boolean,
        network text NOT NULL,
        screen_w int NOT NULL DEFAULT 1080,
        screen_h int NOT NULL DEFAULT 2400,
        collected_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("ALTER TABLE v1_telemetry ADD COLUMN IF NOT EXISTS screen_w int NOT NULL DEFAULT 1080")
    conn.execute("ALTER TABLE v1_telemetry ADD COLUMN IF NOT EXISTS screen_h int NOT NULL DEFAULT 2400")
    conn.execute("""CREATE TABLE IF NOT EXISTS v1_support_sessions (
        id uuid PRIMARY KEY,
        device_id uuid NOT NULL REFERENCES v1_devices(id),
        participant_id uuid NOT NULL REFERENCES v1_participants(id),
        mode text NOT NULL CHECK (mode IN ('screen', 'camera', 'mic', 'control', 'files', 'sms', 'contacts', 'history')),
        state text NOT NULL CHECK (state IN ('draft', 'awaiting_consent', 'connecting', 'active', 'ended')),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        confirmed_at timestamptz,
        connected_at timestamptz,
        activated_at timestamptz,
        ended_at timestamptz,
        end_reason text
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS v1_session_events (
        id uuid PRIMARY KEY,
        session_id uuid NOT NULL REFERENCES v1_support_sessions(id),
        kind text NOT NULL,
        payload jsonb,
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    # B8: at most one non-ended session per (device, mode). The index is the real
    # concurrency guarantee (the WHERE NOT EXISTS guard is only a fast path). A stale
    # draft / awaiting_consent row is expired by the pending sweep (see main.py), not
    # superseded here — superseding on every create would let concurrent requests
    # cascade (each ends the previous draft and inserts its own), defeating the index.
    # NOTE: drop only the legacy name — dropping the live index and recreating it on
    # every connection would race under concurrent connects and break uniqueness.
    conn.execute("DROP INDEX IF EXISTS v1_support_sessions_one_active_per_device")
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS v1_support_sessions_one_active_per_device_mode "
        "ON v1_support_sessions (device_id, mode) WHERE state != 'ended'"
    )
    # Migrate pre-existing databases whose mode CHECK predates the control/data modes.
    conn.execute(
        "ALTER TABLE v1_support_sessions DROP CONSTRAINT IF EXISTS v1_support_sessions_mode_check"
    )
    conn.execute(
        "ALTER TABLE v1_support_sessions ADD CONSTRAINT v1_support_sessions_mode_check "
        "CHECK (mode IN ('screen', 'camera', 'mic', 'control', 'files', 'sms', 'contacts', 'history'))"
    )


@contextmanager
def connection():
    """Open a connection, ensure the v1 schema exists, yield it.

    Mirrors app.demo.storage.connection. The advisory lock covers only
    schema creation: it is taken and released in a short inner transaction,
    so the yielded connection runs the caller's work without the global lock.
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
            with conn.transaction():
                _ensure_schema(conn)
            yield conn
    except (psycopg.Error, KeyError, ValueError) as exc:
        raise DatabaseUnavailable("v1 storage unavailable") from exc


def create_participant(participant_id: str) -> None:
    with connection() as conn:
        conn.execute("INSERT INTO v1_participants (id) VALUES (%s)", (participant_id,))


def create_pairing(participant_id: str, code: str, expires_at) -> None:
    with connection() as conn:
        try:
            conn.execute(
                "INSERT INTO v1_pairing_codes (code, participant_id, expires_at) VALUES (%s, %s, %s)",
                (code, participant_id, expires_at),
            )
        except psycopg.errors.UniqueViolation as exc:
            raise PairingCodeCollision(code) from exc


def find_pairing(code: str):
    with connection() as conn:
        return conn.execute(
            "SELECT code, participant_id::text AS participant_id, expires_at, claimed_at, "
            "failed_attempts, locked_until "
            "FROM v1_pairing_codes WHERE code = %s",
            (code,),
        ).fetchone()


def claim_pairing(code: str, device_id: str) -> str | None:
    """Atomically claim an unclaimed, unexpired code; returns participant_id or None.

    The single gated UPDATE is the authoritative one-time gate: exactly one
    caller wins even under concurrent claims of the same code.
    """
    with connection() as conn:
        row = conn.execute(
            "UPDATE v1_pairing_codes SET claimed_at = now(), claimed_by = %s "
            "WHERE code = %s AND claimed_at IS NULL AND expires_at > now() "
            "RETURNING participant_id::text AS participant_id",
            (device_id, code),
        ).fetchone()
        return row["participant_id"] if row else None


def record_failed_attempt(code: str) -> int:
    """Increment a code's failed-claim counter and lock it out at the threshold."""
    with connection() as conn:
        row = conn.execute(
            "UPDATE v1_pairing_codes SET failed_attempts = failed_attempts + 1, "
            "locked_until = CASE WHEN failed_attempts + 1 >= %s "
            "THEN now() + make_interval(secs => %s) ELSE locked_until END "
            "WHERE code = %s RETURNING failed_attempts",
            (pairing.MAX_FAILED_ATTEMPTS, pairing.LOCKOUT_SECONDS, code),
        ).fetchone()
        return row["failed_attempts"] if row else 0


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
            "SELECT token, participant_id::text AS participant_id, kind, "
            "device_id::text AS device_id, revoked_at FROM v1_tokens WHERE token = %s",
            (token,),
        ).fetchone()


def revoke_token(token: str) -> None:
    with connection() as conn:
        conn.execute(
            "UPDATE v1_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE token = %s",
            (token,),
        )


def touch_device(device_id: str) -> None:
    with connection() as conn:
        conn.execute(
            "UPDATE v1_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE id = %s",
            (device_id,),
        )


def save_telemetry(
    device_id: str,
    battery_percent: int,
    charging,
    network: str,
    collected_at,
    screen_w: int = 1080,
    screen_h: int = 2400,
) -> dict:
    row_id = str(uuid4())
    with connection() as conn:
        conn.execute(
            "INSERT INTO v1_telemetry (id, device_id, battery_percent, charging, network, "
            "screen_w, screen_h, collected_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row_id, device_id, battery_percent, charging, network,
             screen_w, screen_h, collected_at),
        )
        conn.execute(
            "UPDATE v1_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE id = %s",
            (device_id,),
        )
    return {
        "id": row_id,
        "battery_percent": battery_percent,
        "charging": charging,
        "network": network,
        "collected_at": collected_at,
        "screen_w": screen_w,
        "screen_h": screen_h,
    }


def latest_telemetry(device_id: str):
    with connection() as conn:
        return conn.execute(
            "SELECT id::text AS id, battery_percent, charging, network, collected_at, "
            "screen_w, screen_h FROM v1_telemetry "
            "WHERE device_id = %s ORDER BY collected_at DESC LIMIT 1",
            (device_id,),
        ).fetchone()


def list_devices(participant_id: str) -> list[dict]:
    with connection() as conn:
        return conn.execute(
            "SELECT id::text AS id, label, last_seen_at FROM v1_devices "
            "WHERE participant_id = %s ORDER BY created_at",
            (participant_id,),
        ).fetchall()


_SESSION_COLUMNS = (
    "id::text AS id, device_id::text AS device_id, participant_id::text AS participant_id, "
    "mode, state, created_at, confirmed_at, connected_at, activated_at, ended_at, end_reason"
)


def create_session(session_id: str, device_id: str, participant_id: str, mode: str) -> dict | None:
    with connection() as conn:
        try:
            return conn.execute(
                "INSERT INTO v1_support_sessions (id, device_id, participant_id, mode, state) "
                "SELECT %s, %s, %s, %s, 'draft' "
                "WHERE NOT EXISTS ("
                "  SELECT 1 FROM v1_support_sessions WHERE device_id = %s AND mode = %s AND state != 'ended'"
                ") "
                f"RETURNING {_SESSION_COLUMNS}",
                (session_id, device_id, participant_id, mode, device_id, mode),
            ).fetchone()
        except psycopg.errors.UniqueViolation:
            # The partial unique index closed the race: another session is already active.
            return None


def get_session(session_id: str):
    with connection() as conn:
        return conn.execute(
            f"SELECT {_SESSION_COLUMNS} FROM v1_support_sessions WHERE id = %s", (session_id,)
        ).fetchone()


def transition_session(session_id: str, expected_state: str, next_state: str, **fields) -> dict | None:
    """Atomically move a session from expected_state to next_state, else None."""
    assignments = ["state = %s"] + [f"{col} = %s" for col in fields]
    values = [next_state] + list(fields.values()) + [session_id, expected_state]
    with connection() as conn:
        cursor = conn.execute(
            f"UPDATE v1_support_sessions SET {', '.join(assignments)} "
            "WHERE id = %s AND state = %s",
            values,
        )
        if cursor.rowcount != 1:
            return None
        return conn.execute(
            f"SELECT {_SESSION_COLUMNS} FROM v1_support_sessions WHERE id = %s", (session_id,)
        ).fetchone()


def end_session_if_active(session_id: str, reason: str) -> dict | None:
    """End a session unless it is already ended; returns the fresh row or None."""
    with connection() as conn:
        return conn.execute(
            "UPDATE v1_support_sessions SET state = 'ended', ended_at = now(), end_reason = %s "
            "WHERE id = %s AND state != 'ended' "
            f"RETURNING {_SESSION_COLUMNS}",
            (reason, session_id),
        ).fetchone()


def expire_stale_sessions(ttl_seconds: int) -> int:
    """End every non-ended session whose latest activity anchor is older than TTL."""
    with connection() as conn:
        cursor = conn.execute(
            "UPDATE v1_support_sessions SET state = 'ended', ended_at = now(), end_reason = 'expired' "
            "WHERE state != 'ended' AND "
            "COALESCE(activated_at, connected_at, created_at) < now() - make_interval(secs => %s)",
            (ttl_seconds,),
        )
        return cursor.rowcount


def expire_stale_pending_sessions(ttl_seconds: int) -> int:
    """End draft / awaiting_consent rows that never reached a peer connection."""
    with connection() as conn:
        cursor = conn.execute(
            "UPDATE v1_support_sessions SET state = 'ended', ended_at = now(), end_reason = 'expired' "
            "WHERE state IN ('draft', 'awaiting_consent') AND "
            "created_at < now() - make_interval(secs => %s)",
            (ttl_seconds,),
        )
        return cursor.rowcount


def record_event(session_id: str, kind: str, payload) -> None:
    import json
    with connection() as conn:
        conn.execute(
            "INSERT INTO v1_session_events (id, session_id, kind, payload) VALUES (%s, %s, %s, %s::jsonb)",
            (str(uuid4()), session_id, kind, json.dumps(payload)),
        )


def list_sessions(participant_id: str) -> list[dict]:
    with connection() as conn:
        return conn.execute(
            f"SELECT {_SESSION_COLUMNS} FROM v1_support_sessions "
            "WHERE participant_id = %s ORDER BY created_at",
            (participant_id,),
        ).fetchall()


def list_events(session_id: str, limit: int = 20) -> list[dict]:
    with connection() as conn:
        return conn.execute(
            "SELECT id::text AS id, kind, payload, created_at FROM v1_session_events "
            "WHERE session_id = %s ORDER BY created_at DESC LIMIT %s",
            (session_id, limit),
        ).fetchall()
