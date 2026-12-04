import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, step } from '../public/session-lab/model.mjs';
const start=()=>step(step(initial(),'invite'),'approve');
test('invitation alone does not play media',()=>assert.equal(step(initial(),'invite').phase,'waiting'));
test('approval starts muted',()=>assert.deepEqual(start(),{phase:'active',sound:false,reason:''}));
test('sound cannot start in waiting',()=>assert.equal(step(step(initial(),'invite'),'mic').sound,false));
for(const event of ['phone-stop','pc-stop','timeout','disconnect','revoke']) {
 test(`${event} ends and mutes`,()=>assert.deepEqual(step(step(start(),'mic'),event),{phase:'ended',sound:false,reason:event}));
}
test('denial is terminal',()=>assert.equal(step(step(initial(),'invite'),'deny').phase,'ended'));
test('ended session cannot restart by approval or microphone',()=>{const s=step(start(),'pc-stop');assert.deepEqual(step(step(s,'approve'),'mic'),s);});
test('new invitation requires fresh approval',()=>assert.deepEqual(step(step(start(),'pc-stop'),'invite'),{phase:'waiting',sound:false,reason:''}));
