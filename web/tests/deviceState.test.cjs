const {test} = require('node:test');
const assert = require('node:assert/strict');
const {toUiState, readSessionState, stateLabel, dataState, bannerFor} = require('../.test-build/deviceState.js');

test('toUiState maps connecting to loading', () => {
  assert.equal(toUiState('connecting'), 'loading');
});

test('toUiState maps active to active', () => {
  assert.equal(toUiState('active'), 'active');
});

test('toUiState maps unknown/absent/other states to default (fail-soft)', () => {
  assert.equal(toUiState(''), 'default');
  assert.equal(toUiState('ended'), 'default');
  // awaiting_consent is a real backend state but is NOT exposed in
  // active_session (diagnostics filters to {connecting, active}), so the
  // panel must not claim it; it falls back to the neutral chip.
  assert.equal(toUiState('awaiting_consent'), 'default');
});

test('readSessionState returns "" when active_session is absent or null', () => {
  assert.equal(readSessionState({}), '');
  assert.equal(readSessionState({active_session: null}), '');
});

test('readSessionState returns the state string when present', () => {
  assert.equal(readSessionState({active_session: {state: 'active'}}), 'active');
  assert.equal(readSessionState({active_session: {state: 'connecting'}}), 'connecting');
});

test('stateLabel covers the reachable states', () => {
  assert.equal(stateLabel('loading'), 'подключение…');
  assert.equal(stateLabel('active'), 'активно');
  assert.equal(stateLabel('offline'), 'не в сети');
  assert.equal(stateLabel('empty'), 'пусто');
  assert.equal(stateLabel('default'), 'готово');
});

test('dataState: offline wins, then active vs empty by data presence', () => {
  assert.equal(dataState(false, true), 'offline');
  assert.equal(dataState(true, true), 'active');
  assert.equal(dataState(true, false), 'empty');
});

test('bannerFor: null for neutral states, mut for offline/loading, suc for active', () => {
  assert.equal(bannerFor('default'), null);
  assert.equal(bannerFor('empty'), null);
  assert.equal(bannerFor('offline').cls, 'mut');
  assert.equal(bannerFor('loading').cls, 'mut');
  assert.equal(bannerFor('active').cls, 'suc');
});
