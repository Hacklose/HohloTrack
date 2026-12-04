const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Receiver} = require('../.test-build/webrtc.js');
const {byeJson} = require('../.test-build/signal.js');

function fakeWebSocketClass() {
  const instances = [];
  class FakeWebSocket {
    static OPEN = 1;
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 0;
      this.sent = [];
      this.closed = false;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      instances.push(this);
    }
    send(data) { this.sent.push(data); }
    close() { this.closed = true; this.readyState = 3; }
  }
  return {FakeWebSocket, instances};
}

function fakePCClass() {
  const instances = [];
  class FakeRTCPeerConnection {
    constructor() {
      this.ontrack = null;
      this.onicecandidate = null;
      this.closed = false;
      instances.push(this);
    }
    async setRemoteDescription() {}
    async createAnswer() { return {type: 'answer', sdp: 'v=0'}; }
    async setLocalDescription() {}
    async addIceCandidate() {}
    close() { this.closed = true; }
  }
  return {FakeRTCPeerConnection, instances};
}

async function withWebRTC(fake, fn) {
  const originalWebSocket = globalThis.WebSocket;
  const originalRTCPeerConnection = globalThis.RTCPeerConnection;
  globalThis.WebSocket = fake.FakeWebSocket;
  globalThis.RTCPeerConnection = fake.FakeRTCPeerConnection;
  try {
    return await fn();
  } finally {
    globalThis.WebSocket = originalWebSocket;
    globalThis.RTCPeerConnection = originalRTCPeerConnection;
  }
}

test('test_start_passes_token_as_subprotocol', async () => {
  const wsFake = fakeWebSocketClass();
  const pcFake = fakePCClass();
  await withWebRTC({FakeWebSocket: wsFake.FakeWebSocket, FakeRTCPeerConnection: pcFake.FakeRTCPeerConnection}, () => {
    const receiver = new Receiver();
    receiver.start('ws://h/signal', 'tok', () => {}, () => {}, () => {});
    assert.equal(wsFake.instances.length, 1);
    assert.deepEqual(wsFake.instances[0].protocols, ['tok']);
    assert.equal(wsFake.instances[0].url, 'ws://h/signal');
  });
});

test('test_stop_sends_bye', async () => {
  const wsFake = fakeWebSocketClass();
  const pcFake = fakePCClass();
  await withWebRTC({FakeWebSocket: wsFake.FakeWebSocket, FakeRTCPeerConnection: pcFake.FakeRTCPeerConnection}, () => {
    const receiver = new Receiver();
    const closed = [];
    receiver.start('ws://h/signal', 'tok', () => {}, () => {}, (reason) => closed.push(reason));
    const ws = wsFake.instances[0];
    ws.readyState = wsFake.FakeWebSocket.OPEN;
    ws.onopen();
    receiver.stop('user_stopped');
    assert.ok(ws.sent.includes(byeJson()), `expected bye, sent: ${JSON.stringify(ws.sent)}`);
    assert.equal(ws.closed, true);
    assert.deepEqual(closed, ['user_stopped']);
  });
});

test('test_negotiation_error_surfaces', async () => {
  const wsFake = fakeWebSocketClass();
  const pcFake = fakePCClass();
  pcFake.FakeRTCPeerConnection.prototype.setRemoteDescription = async function () {
    throw new Error('boom');
  };
  await withWebRTC({FakeWebSocket: wsFake.FakeWebSocket, FakeRTCPeerConnection: pcFake.FakeRTCPeerConnection}, async () => {
    const receiver = new Receiver();
    const closed = [];
    receiver.start('ws://h/signal', 'tok', () => {}, () => {}, (reason) => closed.push(reason));
    const ws = wsFake.instances[0];
    ws.readyState = wsFake.FakeWebSocket.OPEN;
    ws.onopen();
    ws.onmessage({data: JSON.stringify({type: 'offer', sdp: {type: 'offer', sdp: 'v=0'}})});
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(closed, ['negotiation_failed']);
  });
});
