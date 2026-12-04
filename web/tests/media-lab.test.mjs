import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, transition } from '../public/media-lab/state.mjs';

test('initial state is stopped and muted', () => assert.deepEqual(initial(), {running:false, sound:false}));
test('start does not enable sound', () => assert.deepEqual(transition(initial(), 'start'), {running:true,sound:false}));
test('sound requires a running demo', () => assert.deepEqual(transition(initial(), 'sound-on'), initial()));
test('sound is separately enabled and disabled', () => {
  const active = transition(initial(), 'start');
  const audible = transition(active, 'sound-on');
  assert.deepEqual(audible, {running:true,sound:true});
  assert.deepEqual(transition(audible, 'sound-off'), active);
});
test('stop and replay never preserve sound permission', () => {
  const audible = {running:true,sound:true};
  assert.deepEqual(transition(audible, 'stop'), initial());
  assert.deepEqual(transition(transition(audible,'stop'),'start'), {running:true,sound:false});
});
test('unexpected event fails closed', () => assert.deepEqual(transition({running:true,sound:true}, 'unknown'), initial()));
