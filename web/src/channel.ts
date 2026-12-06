// Persistent pairing-channel WS wrapper for the panel (DOM-only): the web token
// rides the WS subprotocol; control frames leave, notify/screenshot/text arrive.
// Mirrors webrtc.ts (Receiver): open once, one send helper, close idempotently.
//
// The channel is the panel's backbone, so it reconnects with exponential backoff
// on any drop other than an explicit close() or a server auth/kind rejection
// (4001/4004). Transient drops are silent (no "closed" banner): the socket is
// simply reopened and frames resume once it is OPEN again.
import { closeCodeMessage, wsUrl } from './signal';

export class Channel {
  private ws: WebSocket | null = null;
  private closed = false;
  private url = '';
  private token = '';
  private onMessage: (text: string) => void = () => {};
  private onClosed: (reason: string) => void = () => {};
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;

  /** Open the channel (token as the subprotocol) and keep it alive via reconnect. */
  start(
    url: string,
    token: string,
    onMessage: (text: string) => void,
    onClosed: (reason: string) => void,
  ): void {
    this.closed = false;
    this.url = url;
    this.token = token;
    this.onMessage = onMessage;
    this.onClosed = onClosed;
    this.reconnectAttempts = 0;
    this.open();
  }

  private open(): void {
    if (this.closed) return;
    const ws = new WebSocket(wsUrl(this.url), [this.token]);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
    };

    ws.onmessage = (ev) => {
      if (this.closed || this.ws !== ws) return;
      if (typeof ev.data === 'string') this.onMessage(ev.data);
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return; // a stale close from a superseded socket
      this.ws = null;
      if (this.closed) return; // explicit close(); nothing to reconnect
      if (ev.code === 4001 || ev.code === 4004) {
        // Permanent auth/kind rejection: reconnect would loop forever.
        this.closed = true;
        this.onClosed(closeCodeMessage(ev.code));
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // The browser follows an error with onclose; reconnect is scheduled there.
    };
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 30000);
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  /** Send one control frame; dropped while the socket is not open. */
  send(json: string): void {
    if (this.closed || this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(json);
  }

  /** Close the socket and report the reason exactly once. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    if (ws !== null) {
      try {
        ws.close();
      } catch {
        // Already closed or closing; nothing to do.
      }
    }
    this.onClosed('user_stopped');
  }
}
