const {test} = require('node:test');
const assert = require('node:assert/strict');
const {apiUrl, signalUrl, parsePair, parseDiagnostics} = require('../.test-build/api.js');
test('apiUrl trims trailing slash', () => { assert.equal(apiUrl('http://h:8000/', '/api/v1/pair'), 'http://h:8000/api/v1/pair'); });
test('signalUrl carries token', () => { assert.equal(signalUrl('http://h:8000', 's1', 'tok'), 'http://h:8000/api/v1/support-sessions/s1/signal?token=tok'); });
test('parsePair rejects malformed', () => { assert.equal(parsePair('{}'), null); assert.equal(parsePair('nope'), null); });
test('parsePair accepts valid', () => { assert.equal(parsePair('{"code":"123456","web_token":"t","participant_id":"p","expires_at":"2026-01-01T00:00:00Z"}').code, '123456'); });
test('parseDiagnostics tolerates null snapshot', () => { const d = parseDiagnostics('{"devices":[{"id":"d1","label":"x","last_seen_at":null,"latest_snapshot":null,"active_session":null}],"events":[]}'); assert.equal(d.devices[0].latest_snapshot, null); });
