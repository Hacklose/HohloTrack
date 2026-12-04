const {test} = require('node:test');
const assert = require('node:assert/strict');
const {answerJson, iceJson, byeJson, closeCodeMessage, wsUrl, inboundCloseReason} = require('../.test-build/signal.js');
test('answerJson shape', () => { assert.equal(answerJson('answer', 'v=0'), '{"type":"answer","sdp":{"type":"answer","sdp":"v=0"}}'); });
test('iceJson null mid', () => { assert.equal(iceJson(null, 0, 'c:1'), '{"type":"ice","candidate":{"sdpMid":null,"sdpMLineIndex":0,"candidate":"c:1"}}'); });
test('closeCodeMessage maps', () => { assert.equal(closeCodeMessage(4001), 'Неверный токен'); assert.equal(closeCodeMessage(999), 'Соединение закрыто (код 999)'); });
test('wsUrl normalizes scheme', () => {
  assert.equal(wsUrl('http://h:8000/x'), 'ws://h:8000/x');
  assert.equal(wsUrl('https://h/x'), 'wss://h/x');
  assert.equal(wsUrl('ws://h/x'), 'ws://h/x');
});
test('inboundCloseReason maps bye', () => {
  assert.equal(inboundCloseReason('bye'), 'participant_left');
  assert.equal(inboundCloseReason('offer'), null);
});
test('closeCodeMessage 4004', () => { assert.equal(closeCodeMessage(4004), 'Сеанс недоступен'); });
test('byeJson shape', () => { assert.equal(byeJson(), '{"type":"bye"}'); });
