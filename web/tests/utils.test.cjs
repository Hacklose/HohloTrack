const {test} = require('node:test');
const assert = require('node:assert/strict');
const {kindLabel, formatBytes, activeSessionOf, activeSessionsByMode} = require('../.test-build/utils.js');

test('kindLabel maps bookmark/search/default', () => {
  assert.equal(kindLabel('bookmark'), 'Закладка');
  assert.equal(kindLabel('search'), 'Поиск');
  assert.equal(kindLabel('x'), 'История');
});

test('formatBytes formats and nulls', () => {
  assert.equal(formatBytes(0), '—');
  assert.equal(formatBytes(1536), '1.5 КБ');
  assert.equal(formatBytes(1048576), '1.0 МБ');
});

test('activeSessionsByMode empty devices → empty map', () => {
  assert.equal(activeSessionsByMode([]).size, 0);
});

test('activeSessionsByMode first device wins per mode', () => {
  const devices = [
    {id: 'd1', label: 'x', active_session: {state: 'active', id: 'a', mode: 'screen'}},
    {id: 'd2', label: 'y', active_session: {state: 'active', id: 'b', mode: 'screen'}},
  ];
  const map = activeSessionsByMode(devices);
  assert.equal(map.size, 1);
  assert.deepEqual(map.get('screen'), {id: 'a', mode: 'screen'});
});

test('activeSessionOf ignores non-active session', () => {
  assert.equal(activeSessionOf({id: 'd', label: 'x', active_session: {state: 'ended', id: 'a', mode: 'screen'}}), null);
});
