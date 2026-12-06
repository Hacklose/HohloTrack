const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeBattery, networkLabel, normalizeDevice, journalEntries, pushCapped} = require('../.test-build/telemetry.js');

test('normalizeBattery clamps and nulls', () => {
  assert.deepEqual(normalizeBattery(78, true), {percent: 78, charging: true});
  assert.deepEqual(normalizeBattery(-5, null), {percent: 0, charging: null});
  assert.deepEqual(normalizeBattery(999, false), {percent: 100, charging: false});
  assert.deepEqual(normalizeBattery('x', null), {percent: null, charging: null});
});
test('networkLabel maps', () => { assert.equal(networkLabel('wifi'), 'Wi-Fi'); assert.equal(networkLabel('bogus'), 'bogus'); });
test('normalizeDevice null snapshot → нет данных + offline', () => {
  const v = normalizeDevice({id:'d1', label:'x', last_seen_at:null, online:false, latest_snapshot:null, active_session:null});
  assert.deepEqual(v, {online:false, batteryLabel:'нет данных', networkLabel:'нет данных', screenW:1080, screenH:2400});
});
test('normalizeDevice with snapshot → online + real labels', () => {
  const v = normalizeDevice({id:'d1', label:'x', last_seen_at:'2026-01-01T00:00:00Z', online:true, latest_snapshot:{id:'s1', battery_percent:68, charging:true, network:'wifi', collected_at:'2026-01-01T00:00:00Z', screen_w:1440, screen_h:3200}, active_session:null});
  assert.deepEqual(v, {online:true, batteryLabel:'68%', networkLabel:'Wi-Fi', screenW:1440, screenH:3200});
});
test('test_online_expires', () => {
  const snap = {id:'s1', battery_percent:68, charging:true, network:'wifi', collected_at:'2026-01-01T00:00:00Z'};
  // The server marks this device offline (TTL-expired) even though it has a non-null snapshot.
  const offline = normalizeDevice({id:'d1', label:'x', last_seen_at:'2026-01-01T00:00:00Z', online:false, latest_snapshot:snap, active_session:null});
  assert.equal(offline.online, false);
  // And vice versa: the server marks it online even with no snapshot.
  const online = normalizeDevice({id:'d2', label:'y', last_seen_at:null, online:true, latest_snapshot:null, active_session:null});
  assert.equal(online.online, true);
});
test('test_journal_excludes_text_events', () => {
  const events = [
    {kind:'created', payload:{from:'draft', to:'awaiting_consent'}},
    {kind:'end', payload:{reason:'user_stopped'}},
  ];
  const journal = journalEntries(events);
  assert.equal(journal.length, events.length);
  assert.ok(journal.some((e) => e.includes('created')));
  assert.ok(journal.some((e) => e.includes('user_stopped')));
  for (const captured of ['secret@1', 'Password123', 'Hello, world']) {
    assert.equal(journal.includes(captured), false, `journal must never include captured text: ${captured}`);
  }
});
test('test_text_buffer_capped', () => {
  let list = [];
  for (let i = 0; i < 250; i++) list = pushCapped(list, `t${i}`, 200);
  assert.equal(list.length, 200);
  assert.equal(list[0], 't50');
  assert.equal(list[1], 't51');
  assert.equal(list[199], 't249');
  const small = pushCapped([], 'a', 200);
  assert.deepEqual(small, ['a']);
});
