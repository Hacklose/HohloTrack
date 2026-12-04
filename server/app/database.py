"""One short PostgreSQL probe; no application data is read or written."""

import os


class DatabaseUnavailable(RuntimeError):
    """The configured database could not be verified."""


def check_database() -> None:
    """Authenticate, execute SELECT 1, and close the connection."""
    try:
        settings = {
            "host": os.environ["POSTGRES_HOST"],
            "port": int(os.environ["POSTGRES_PORT"]),
            "dbname": os.environ["POSTGRES_DB"],
            "user": os.environ["POSTGRES_USER"],
            "password": os.environ["POSTGRES_PASSWORD"],
        }
        if not all(settings.values()) or not 1 <= settings["port"] <= 65535:
            raise ValueError("Invalid database configuration")
    except (KeyError, ValueError) as exc:
        raise DatabaseUnavailable("Invalid database configuration") from exc

    try:
        import psycopg
    except ImportError as exc:
        raise DatabaseUnavailable("Database driver unavailable") from exc

    try:
        with psycopg.connect(
            **settings,
            connect_timeout=2,
            options="-c statement_timeout=1000",
            autocommit=True,
        ) as connection:
            if connection.execute("SELECT 1").fetchone() != (1,):
                raise DatabaseUnavailable("Unexpected database probe result")
    except psycopg.Error as exc:
        raise DatabaseUnavailable("Database probe failed") from exc
