const {test} = require('node:test');
const assert = require('node:assert/strict');
const {apiUrl, signalUrl, parsePair, parseDiagnostics, diagnostics} = require('../.test-build/api.js');

async function withFetch(stub, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test('apiUrl trims trailing slash', () => { assert.equal(apiUrl('http://h:8000/', '/api/v1/pair'), 'http://h:8000/api/v1/pair'); });
test('signalUrl carries token', () => { assert.equal(signalUrl('http://h:8000', 's1', 'tok'), 'http://h:8000/api/v1/support-sessions/s1/signal?token=tok'); });
test('parsePair rejects malformed', () => { assert.equal(parsePair('{}'), null); assert.equal(parsePair('nope'), null); });
test('parsePair accepts valid', () => { assert.equal(parsePair('{"code":"123456","web_token":"t","participant_id":"p","expires_at":"2026-01-01T00:00:00Z"}').code, '123456'); });
test('parseDiagnostics tolerates null snapshot', () => { const d = parseDiagnostics('{"devices":[{"id":"d1","label":"x","last_seen_at":null,"latest_snapshot":null,"active_session":null}],"events":[]}'); assert.equal(d.devices[0].latest_snapshot, null); });
test('parseDiagnostics carries online', () => {
  const d = parseDiagnostics('{"devices":[{"id":"d1","label":"x","last_seen_at":null,"online":true,"latest_snapshot":null,"active_session":null},{"id":"d2","label":"y","last_seen_at":null,"online":false,"latest_snapshot":null,"active_session":null}],"events":[]}');
  assert.equal(d.devices[0].online, true);
  assert.equal(d.devices[1].online, false);
});

test('test_api_discriminates_status', async () => {
  const ok = await withFetch(
    async () => new Response('{"devices":[],"events":[]}', { status: 200 }),
    () => diagnostics('http://h', 'tok'),
  );
  assert.deepEqual(ok, { status: 'ok', data: { devices: [], events: [] } });

  const serverError = await withFetch(
    async () => new Response('boom', { status: 500 }),
    () => diagnostics('http://h', 'tok'),
  );
  assert.deepEqual(serverError, { status: 'error' });

  const networkError = await withFetch(
    async () => { throw new Error('net down'); },
    () => diagnostics('http://h', 'tok'),
  );
  assert.deepEqual(networkError, { status: 'error' });

  const parseError = await withFetch(
    async () => new Response('not json', { status: 200 }),
    () => diagnostics('http://h', 'tok'),
  );
  assert.deepEqual(parseError, { status: 'error' });
});

test('test_401_triggers_logout', async () => {
  const result = await withFetch(
    async () => new Response('', { status: 401 }),
    () => diagnostics('http://h', 'tok'),
  );
  assert.deepEqual(result, { status: 'unauthorized' });
});
