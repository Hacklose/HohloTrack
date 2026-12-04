"""Pairing primitives: one-time code and opaque token generation (no I/O)."""

import secrets
import string

CODE_LENGTH = 6
CODE_TTL_SECONDS = 600  # 10 minutes
MAX_FAILED_ATTEMPTS = 5  # wrong-state claim attempts before a code is locked out
LOCKOUT_SECONDS = 300  # how long a locked-out code stays rejected (5 minutes)


def generate_code() -> str:
    return "".join(secrets.choice(string.digits) for _ in range(CODE_LENGTH))


def generate_token() -> str:
    return secrets.token_urlsafe(32)
