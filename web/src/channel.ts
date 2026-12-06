// Persistent pairing-channel WS wrapper for the panel (DOM-only): the web token
// rides the WS subprotocol; control frames leave, notify/screenshot/text arrive.
// Mirrors webrtc.ts (Receiver): open once, one send helper, close idempotently.
import { closeCodeMessage, wsUrl } from './signal';

export class Channel {
  private ws: WebSocket | null = null;
  private closed = false;
  private onClosed: (reason: string) => void = () => {};

  /** Open the channel (token as the subprotocol) and start relaying frames. */
  start(
    url: string,
    token: string,
    onMessage: (text: string) => void,
    onClosed: (reason: string) => void,
  ): void {
    this.closed = false;
    this.onClosed = onClosed;

    const ws = new WebSocket(wsUrl(url), [token]);
    this.ws = ws;

    ws.onmessage = (ev) => {
      if (this.closed) return;
      if (typeof ev.data === 'string') onMessage(ev.data);
    };

    ws.onclose = (ev) => {
      this.finish(closeCodeMessage(ev.code));
    };

    ws.onerror = () => {
      // The browser follows an error with onclose; nothing to do here.
    };
  }

  /** Send one control frame; dropped while the socket is not open. */
  send(json: string): void {
    if (this.closed || this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(json);
  }

  /** Close the socket and report the reason exactly once. */
  close(): void {
    this.finish('user_stopped');
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    const ws = this.ws;
    this.ws = null;
    if (ws !== null) ws.close();
    this.onClosed(reason);
  }
}
