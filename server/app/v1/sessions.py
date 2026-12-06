"""Support-session state machine (pure logic, no I/O)."""

MODES = frozenset({"screen", "camera", "mic", "control", "files", "sms", "contacts", "history"})
# Modes answered by a single channel snapshot (no consent/connect/activate lifecycle).
DATA_MODES = frozenset({"files", "sms", "contacts", "history"})
STATES = ("draft", "awaiting_consent", "connecting", "active", "ended")
# A session is only "active" once the device has actually started connecting
# or streaming: a draft / awaiting_consent row is NOT an active session.
ACTIVE_STATES = frozenset({"connecting", "active"})
END_REASONS = frozenset({
    "user_stopped", "participant_left", "expired", "permission_lost",
    "system_stopped", "revoked", "connection_lost", "completed",
})

SESSION_TTL_SECONDS = 3600
# Draft / awaiting_consent rows that never progressed to a peer connection are
# stale: the panel may create a new request for the same mode at any time, so a
# pending row must not linger (and, per the active-only uniqueness rule, it does
# not block a new session — this sweep just keeps the table clean).
PENDING_SESSION_TTL_SECONDS = 60
SWEEP_INTERVAL_SECONDS = 60

_TRANSITIONS = {
    "draft": {"confirm": "awaiting_consent", "end": "ended"},
    "awaiting_consent": {"connect": "connecting", "end": "ended"},
    "connecting": {"activate": "active", "end": "ended"},
    "active": {"end": "ended"},
}


def transition(state: str, event: str) -> str:
    """Return the next state for a valid (state, event) pair, else ValueError."""
    if state not in STATES:
        raise ValueError(f"unknown state: {state}")
    if event not in _TRANSITIONS.get(state, {}):
        raise ValueError(f"invalid transition {state!r} -> {event!r}")
    return _TRANSITIONS[state][event]
