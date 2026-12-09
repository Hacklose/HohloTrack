const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parseRoute} = require('../.test-build/router.js');

test('parseRoute empty hash → dashboard, no id', () => {
  assert.equal(parseRoute('').page, 'dashboard');
  assert.equal(parseRoute('').id, undefined);
});

test('parseRoute parses device id', () => {
  assert.deepEqual(parseRoute('#/devices/x1'), {page: 'devices', id: 'x1'});
});

test('parseRoute hash without leading slash', () => {
  assert.equal(parseRoute('#devices').page, 'devices');
  assert.equal(parseRoute('#devices').id, undefined);
});
