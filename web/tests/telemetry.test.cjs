const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeBattery, networkLabel, normalizeDevice} = require('../.test-build/telemetry.js');
test('normalizeBattery clamps and nulls', () => {
  assert.deepEqual(normalizeBattery(78, true), {percent: 78, charging: true});
  assert.deepEqual(normalizeBattery(-5, null), {percent: 0, charging: null});
  assert.deepEqual(normalizeBattery(999, false), {percent: 100, charging: false});
  assert.deepEqual(normalizeBattery('x', null), {percent: null, charging: null});
});
test('networkLabel maps', () => { assert.equal(networkLabel('wifi'), 'Wi-Fi'); assert.equal(networkLabel('bogus'), 'bogus'); });
test('normalizeDevice null snapshot → нет данных + offline', () => {
  const v = normalizeDevice({id:'d1', label:'x', last_seen_at:null, latest_snapshot:null, active_session:null});
  assert.deepEqual(v, {online:false, batteryLabel:'нет данных', networkLabel:'нет данных'});
});
test('normalizeDevice with snapshot → online + real labels', () => {
  const v = normalizeDevice({id:'d1', label:'x', last_seen_at:'2026-01-01T00:00:00Z', latest_snapshot:{id:'s1', battery_percent:68, charging:true, network:'wifi', collected_at:'2026-01-01T00:00:00Z'}, active_session:null});
  assert.deepEqual(v, {online:true, batteryLabel:'68%', networkLabel:'Wi-Fi'});
});
