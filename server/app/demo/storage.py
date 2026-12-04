"""One isolated synthetic snapshot; no real device or account information."""
import os
from uuid import uuid4
from contextlib import contextmanager
from app.database import DatabaseUnavailable


@contextmanager
def connection():
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError as exc:
        raise DatabaseUnavailable('Database driver unavailable') from exc
    try:
        with psycopg.connect(
            host=os.environ['POSTGRES_HOST'], port=int(os.environ['POSTGRES_PORT']),
            dbname=os.environ['POSTGRES_DB'], user=os.environ['POSTGRES_USER'],
            password=os.environ['POSTGRES_PASSWORD'], connect_timeout=2,
            options='-c statement_timeout=2000 -c timezone=UTC', row_factory=dict_row,
        ) as conn:
            # Transaction-scoped lock serializes first-time schema creation.
            conn.execute('SELECT pg_advisory_xact_lock(301003)')
            conn.execute('''CREATE TABLE IF NOT EXISTS demo_snapshot (
                slot integer PRIMARY KEY CHECK (slot = 1),
                id uuid NOT NULL UNIQUE,
                collected_at timestamptz NOT NULL,
                battery_percent integer NOT NULL CHECK (battery_percent = 68),
                network text NOT NULL CHECK (network = 'wifi')
            )''')
            yield conn
    except (psycopg.Error, KeyError, ValueError) as exc:
        raise DatabaseUnavailable('Demo storage unavailable') from exc


def save_snapshot():
    with connection() as conn:
        return conn.execute('''INSERT INTO demo_snapshot
            (slot, id, collected_at, battery_percent, network)
            VALUES (1, %s, CURRENT_TIMESTAMP, 68, 'wifi')
            ON CONFLICT (slot) DO UPDATE SET id = EXCLUDED.id,
                collected_at = EXCLUDED.collected_at
            RETURNING id, collected_at, battery_percent, network''', (uuid4(),)).fetchone()


def latest_snapshot():
    with connection() as conn:
        return conn.execute('''SELECT id, collected_at, battery_percent, network
            FROM demo_snapshot WHERE slot = 1''').fetchone()
