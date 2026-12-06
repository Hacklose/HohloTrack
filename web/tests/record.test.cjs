const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recordWavDataUrl } = require('../.test-build/record.js');

function wavBytes(dataUrl) {
  return Uint8Array.from(Buffer.from(dataUrl.split(',')[1], 'base64'));
}

test('recordWavDataUrl wraps PCM chunks in a WAV header', () => {
  const url = recordWavDataUrl(['AAA=', 'AAA='], 8000);
  assert.match(url, /^data:audio\/wav;base64,/);
  const bytes = wavBytes(url);
  const dv = new DataView(bytes.buffer);
  const tag = (off, len) => String.fromCharCode(...bytes.slice(off, off + len));
  assert.equal(tag(0, 4), 'RIFF');
  assert.equal(dv.getUint32(4, true), 40); // RIFF size = file size (48) - 8
  assert.equal(tag(8, 4), 'WAVE');
  assert.equal(tag(12, 4), 'fmt ');
  assert.equal(dv.getUint32(16, true), 16); // fmt chunk size
  assert.equal(dv.getUint16(20, true), 1); // PCM16
  assert.equal(dv.getUint16(22, true), 1); // mono
  assert.equal(dv.getUint32(24, true), 8000); // sample rate
  assert.equal(dv.getUint32(28, true), 16000); // byte rate
  assert.equal(dv.getUint16(32, true), 2); // block align
  assert.equal(dv.getUint16(34, true), 16); // bits per sample
  assert.equal(tag(36, 4), 'data');
  assert.equal(dv.getUint32(40, true), 4); // PCM length
});

test('recordWavDataUrl on no chunks yields a header-only WAV', () => {
  const bytes = wavBytes(recordWavDataUrl([], 8000));
  assert.equal(bytes.length, 44);
});
