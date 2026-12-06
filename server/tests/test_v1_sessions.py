import pytest

from app.v1 import sessions


def test_constants():
    assert sessions.MODES == frozenset({
        "screen", "camera", "mic", "control", "files", "sms", "contacts", "history",
    })
    assert sessions.DATA_MODES == frozenset({"files", "sms", "contacts", "history"})
    assert sessions.STATES == ("draft", "awaiting_consent", "connecting", "active", "ended")
    assert sessions.END_REASONS == frozenset({
        "user_stopped", "participant_left", "expired", "permission_lost",
        "system_stopped", "revoked", "connection_lost", "completed",
    })
    assert sessions.ACTIVE_STATES == frozenset({"connecting", "active"})


@pytest.mark.parametrize("state,event,expected", [
    ("draft", "confirm", "awaiting_consent"),
    ("awaiting_consent", "connect", "connecting"),
    ("connecting", "activate", "active"),
])
def test_legal_transitions(state, event, expected):
    assert sessions.transition(state, event) == expected


@pytest.mark.parametrize("state", ["draft", "awaiting_consent", "connecting", "active"])
def test_end_from_any_non_terminal_state(state):
    assert sessions.transition(state, "end") == "ended"


@pytest.mark.parametrize("state,event", [
    ("draft", "activate"),
    ("ended", "confirm"),
    ("active", "confirm"),
    ("connecting", "confirm"),
    ("draft", "unknown"),
    ("ended", "end"),
])
def test_illegal_transitions_raise(state, event):
    with pytest.raises(ValueError):
        sessions.transition(state, event)
