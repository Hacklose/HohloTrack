const {test} = require('node:test');
const assert = require('node:assert/strict');
const {answerJson, iceJson, closeCodeMessage} = require('../.test-build/signal.js');
test('answerJson shape', () => { assert.equal(answerJson('answer', 'v=0'), '{"type":"answer","sdp":{"type":"answer","sdp":"v=0"}}'); });
test('iceJson null mid', () => { assert.equal(iceJson(null, 0, 'c:1'), '{"type":"ice","candidate":{"sdpMid":null,"sdpMLineIndex":0,"candidate":"c:1"}}'); });
test('closeCodeMessage maps', () => { assert.equal(closeCodeMessage(4001), 'Неверный токен'); assert.equal(closeCodeMessage(999), 'Соединение закрыто (код 999)'); });
