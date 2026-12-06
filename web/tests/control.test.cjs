const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mapVideoTap, assembleScreenshot, scrollDir} = require('../.test-build/control.js');

test('mapVideoTap maps letterbox taps to screen pixels', () => {
  // 640x480 box containing a 1080x2400 screen: scale 0.2, content 216x480 centred (offsetX 212, offsetY 0).
  assert.deepEqual(mapVideoTap(100, 50, 640, 480, 1080, 2400), { x: 0, y: 250 });
  assert.deepEqual(mapVideoTap(320, 240, 640, 480, 1080, 2400), { x: 540, y: 1200 });
});

test('assembleScreenshot joins chunks in seq order', () => {
  assert.equal(
    assembleScreenshot('{"seq":1,"total":2,"data":"b"}', '{"seq":0,"total":2,"data":"a"}'),
    'ab',
  );
  assert.equal(assembleScreenshot('junk', '{"seq":0,"total":1,"data":"z"}'), 'z');
});

test('scrollDir maps wheel delta', () => {
  assert.equal(scrollDir(-120), 'up');
  assert.equal(scrollDir(120), 'down');
});
