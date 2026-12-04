// Pure builders for the signaling WS messages the web sends to the relay.
// Key order is load-bearing: the Android peer and the tests pin byte-exact JSON,
// so each message is built with JSON.stringify on a literal written in the right order.
// Consumed by webrtc.ts (Task 7). No DOM, no React here.

/** `{"type":"answer","sdp":{"type":<sdpType>,"sdp":<sdp>}}` */
export function answerJson(sdpType: string, sdp: string): string {
  return JSON.stringify({ type: 'answer', sdp: { type: sdpType, sdp } });
}

/** `{"type":"ice","candidate":{"sdpMid":<sdpMid>,"sdpMLineIndex":<i>,"candidate":<c>}}` — a null `sdpMid` serializes as literal `null`. */
export function iceJson(sdpMid: string | null, sdpMLineIndex: number, candidate: string): string {
  return JSON.stringify({ type: 'ice', candidate: { sdpMid, sdpMLineIndex, candidate } });
}

/** `{"type":"bye"}` */
export function byeJson(): string {
  return JSON.stringify({ type: 'bye' });
}

/** Human message for a signaling WS close code. */
export function closeCodeMessage(code: number): string {
  if (code === 4001) return 'Неверный токен';
  if (code === 4004) return 'Сеанс недоступен';
  return `Соединение закрыто (код ${code})`;
}

/** Map an HTTP(S) URL to the WebSocket scheme the browser `WebSocket` constructor accepts.
 *  http:→ws:, https:→wss:; ws:/wss:/anything else is left unchanged. */
export function wsUrl(url: string): string {
  if (url.startsWith('http://')) return 'ws://' + url.slice('http://'.length);
  if (url.startsWith('https://')) return 'wss://' + url.slice('https://'.length);
  return url;
}

/** Map an inbound signaling `type` to the `onClosed` reason; only `bye` closes the receiver. */
export function inboundCloseReason(type: string): string | null {
  return type === 'bye' ? 'participant_left' : null;
}
