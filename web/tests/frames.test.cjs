const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parseClipboard, parseLocation, parseFiles, parseSms, parseContacts, parseCallLog, parseRecord, parseRecordDone, parseHistory} = require('../.test-build/frames.js');

test('parseClipboard reads a copied-string frame', () => {
  assert.deepEqual(
    parseClipboard('{"type":"clipboard","label":"Chrome","text":"секрет"}'),
    { label: 'Chrome', text: 'секрет' },
  );
  assert.deepEqual(parseClipboard('{"type":"clipboard","text":"x"}'), { label: '', text: 'x' });
  assert.equal(parseClipboard('not json'), null);
  assert.equal(parseClipboard('{"type":"clipboard"}'), null);
  assert.equal(parseClipboard('{"type":"clipboard","text":42}'), null);
});

test('parseLocation reads coordinates with age', () => {
  assert.deepEqual(
    parseLocation('{"type":"location","lat":55.75,"lon":37.62,"age":1500}'),
    { lat: 55.75, lon: 37.62, age: 1500 },
  );
  assert.equal(parseLocation('{"type":"location","lat":1}'), null);
  assert.equal(parseLocation('{"type":"location","lat":"x","lon":1,"age":0}'), null);
});

test('parseFiles lists file rows', () => {
  assert.deepEqual(
    parseFiles('{"type":"files","items":[{"id":"7","uri":"/sdcard/a.txt","name":"a.txt","size":12,"mime":"text/plain"},{"id":"9","uri":"/sdcard/b.mp4","name":"b.mp4","size":0,"mime":"video/mp4"}]}'),
    [
      { id: '7', uri: '/sdcard/a.txt', name: 'a.txt', size: 12, mime: 'text/plain' },
      { id: '9', uri: '/sdcard/b.mp4', name: 'b.mp4', size: 0, mime: 'video/mp4' },
    ],
  );
  assert.deepEqual(parseFiles('{"type":"files","items":[]}'), []);
  assert.deepEqual(
    parseFiles('{"type":"files","items":[{"uri":"x","size":"junk"}]}'),
    [{ id: '', uri: 'x', name: '', size: 0, mime: '' }],
  );
  assert.deepEqual(parseFiles('{"type":"files"}'), []);
  assert.deepEqual(parseFiles('{"type":"files","items":"junk"}'), []);
});

test('parseSms reads an incoming message', () => {
  assert.deepEqual(
    parseSms('{"type":"sms","address":"+7999","body":"Привет","ts":1700000000000}'),
    { address: '+7999', body: 'Привет', ts: 1700000000000 },
  );
  assert.equal(parseSms('{"type":"sms","body":"x"}'), null);
  assert.equal(parseSms('{"type":"sms","address":"x","body":42}'), null);
});

test('parseContacts lists contact rows', () => {
  assert.deepEqual(
    parseContacts('{"type":"contacts","items":[{"name":"Иван","number":"+7916"}]}'),
    [{ name: 'Иван', number: '+7916' }],
  );
  assert.deepEqual(parseContacts('{"type":"contacts"}'), []);
  assert.deepEqual(
    parseContacts('{"type":"contacts","items":[{"name":"a","number":"1"},{"name":"b"}]}'),
    [{ name: 'a', number: '1' }, { name: 'b', number: '' }],
  );
});

test('parseCallLog lists call rows', () => {
  assert.deepEqual(
    parseCallLog('{"type":"calllog","items":[{"number":"+7916","duration":30,"ts":1700000000000}]}'),
    [{ number: '+7916', duration: 30, ts: 1700000000000 }],
  );
  assert.deepEqual(parseCallLog('{"type":"calllog","items":[{"number":"x"}]}'), [{ number: 'x', duration: 0, ts: 0 }]);
  assert.deepEqual(parseCallLog('{"type":"calllog"}'), []);
});

test('parseRecord reads a recorded chunk', () => {
  assert.deepEqual(
    parseRecord('{"type":"record","number":"+7916","seq":3,"data":"AAA="}'),
    { number: '+7916', seq: 3, data: 'AAA=' },
  );
  assert.equal(parseRecord('{"type":"record","number":"+7916","seq":"x","data":"AAA="}'), null);
  assert.equal(parseRecord('{"type":"record","data":"AAA="}'), null);
});

test('parseRecordDone marks the call over', () => {
  assert.deepEqual(
    parseRecordDone('{"type":"recordDone","number":"+7916","seconds":42}'),
    { number: '+7916', seconds: 42 },
  );
  assert.equal(parseRecordDone('{"type":"recordDone","number":"+7916"}'), null);
});

test('parseHistory lists browser rows with kind', () => {
  assert.deepEqual(
    parseHistory('{"type":"history","items":[{"browser":"Chrome","kind":"history","title":"Google","url":"https://google.com","ts":1700000000000}]}'),
    [{ browser: 'Chrome', kind: 'history', title: 'Google', url: 'https://google.com', ts: 1700000000000 }],
  );
  assert.deepEqual(
    parseHistory('{"type":"history","items":[{"title":"x","url":"y"}]}'),
    [{ browser: '', kind: 'history', title: 'x', url: 'y', ts: 0 }],
  );
  assert.deepEqual(parseHistory('{"type":"history"}'), []);
});

